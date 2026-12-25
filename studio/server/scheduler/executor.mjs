// @ts-check
import path from 'node:path';
import { effectiveApproval } from '../../../shared/policy.mjs';
import { evaluateExecutionGate } from '../access-gate.mjs';
import { digest } from '../accounting.mjs';
import { uid, now, check } from '../../../shared/io.mjs';
import { describe } from '../../../adapters/api.mjs';
import { safeText } from '../../../adapters/stdio.mjs';
import { isQuotaError, label } from './planner.mjs';

/**
 * 执行单个调度子任务：包含统一门禁校验、API 外发材料确认、分支上下文注入、
 * Worktree 隔离分配、底层引擎调用、UsageLedger 记账与产物版本自动同步。
 * @param {any} scheduler
 * @param {any} x
 * @param {any} task
 * @param {any} member
 * @param {string} prompt
 * @param {any[]} [selected]
 * @param {(() => string) | undefined} [recoverText]
 */
export async function performTask(scheduler, x, task, member, prompt, selected = x.attachments, recoverText = undefined) {
  const { id, t, run } = x;
  const ctrl = new AbortController();
  const attemptId = uid('att');
  const current = () => x.tasks.get(task.id)?.attemptId === attemptId && task.attempt_id === attemptId;
  const tc = { task, member, attemptId, controller: ctrl, control: /** @type {any} */ (null), ticket: /** @type {any} */ (null) };
  x.tasks.set(task.id, tc);
  task.attempt_id = attemptId;
  if (!Array.isArray(task.attempts)) task.attempts = [];
  /** @type {Record<string, any>} */
  const attemptRecord = { attempt_id: attemptId, started_at: now(), status: 'running', member_id: member.id, model: member.model, effort: member.effort };
  task.attempts.push(attemptRecord);
  task.status = 'running';
  task.step = '正在连接';
  task.started_at = attemptRecord.started_at;
  scheduler.save(run, task);
  try {
    const connection = scheduler.registry.get(member.connection_id);
    check(connection && !connection.disabled, '成员连接已停用');
    const api = member.kind === 'api';
    let text = prompt;
    let materials = selected;
    let includeContext = x.data.includeContext;
    const gate = evaluateExecutionGate({
      entry: x.data.origin === 'review' ? 'review' : x.data.origin === 'retry' ? 'retry' : x.data.origin?.startsWith('mcp') ? 'mcp' : 'main',
      member,
      connection,
      thread: t,
      config: scheduler.store.getStudioConfig(),
      permission: run.permission,
      phase: task.phase,
      origin: x.data.origin || '',
      hasAttachments: Array.isArray(materials) && materials.length > 0,
      hasQuotes: Array.isArray(x.data?.quotes) && x.data.quotes.length > 0,
      includeContext: Boolean(includeContext),
      injectedContext: Boolean(x.injectedContext),
    });
    check(gate.allowed, gate.note, 403);
    const needApiConfirm = gate.needMaterialConfirm;
    if (needApiConfirm) {
      const answer = await scheduler.ask(x, task, {
        type: 'materials',
        title: '确认发送给 ' + member.name + ' 的材料',
        text: task.instruction,
        model: member.model,
        service: connection.url,
        wanted: task.wanted,
        available: x.attachments.map(describe),
        preselected: materials.map((/** @type {any} */ a) => a.id),
        includeContext: !!includeContext,
      }, tc);
      if (!current()) return;
      if (!answer) {
        task.status = 'declined';
        task.step = '未授权发送';
        return;
      }
      ({ text, materials, includeContext } = answer);
    }
    if (api) {
      task.outgoing = text;
      task.sent = materials.map(describe);
      task.audit = {
        mode: needApiConfirm ? 'confirmed' : 'direct-text-only',
        service: connection.url,
        model: member.model,
        member_id: member.id,
        body_hash: digest(text),
        body_length: text.length,
        include_context: !!includeContext,
        attachments: task.sent,
        at: now(),
      };
    }
    // 分支首轮无缝续接 + 多文件夹项目边界提示（仅对尚无底层会话的本地成员注入，绝不绕过 API 门禁）
    if (!api && !member.session_id) {
      const extraBlocks = [];
      const allDirs = Array.isArray(t.workspaces) && t.workspaces.length ? t.workspaces : [t.workspace].filter(Boolean);
      if (!t.unassigned && (allDirs.length > 1 || t.project_files?.length)) {
        extraBlocks.push([
          '【多文件夹项目范围】',
          '主工作目录：' + allDirs[0],
          allDirs.length > 1 ? '附加项目目录：\n- ' + allDirs.slice(1).join('\n- ') : '',
          t.project_files?.length ? '项目焦点文件：\n- ' + t.project_files.join('\n- ') : '',
        ].filter(Boolean).join('\n'));
      }
      if (t.forked_from?.thread_id) {
        const hist = scheduler.store.getMessages(id, { limit: 24, includeMemo: false })
          .filter((/** @type {any} */ m) => m.sender !== 'system' && m.run_id !== run.id)
          .slice(-10);
        if (hist.length) {
          const snippet = hist
            .map((/** @type {any} */ m) => `${m.sender === 'user' ? '用户' : (m.display_name || m.sender)}：${String(m.summary || '').slice(0, 550)}`)
            .join('\n\n')
            .slice(0, 5500);
          extraBlocks.push(`【分支前公开对话背景（已从「${t.forked_from.title || t.forked_from.thread_id}」分支，仅供参考）】\n${snippet}`);
        }
      }
      if (extraBlocks.length) text = extraBlocks.join('\n\n') + '\n\n' + text;
    }
    // 统一 Worktree 调度层管理：worktree 模式下为所有受支持的本地引擎分配独立工作树目录
    let workCwd = t.workspace || scheduler.store.defaultWorkspace;
    let wtBinding = null;
    if (!api && run.permission === 'worktree' && scheduler.worktrees && member.driver !== 'cli') {
      wtBinding = await scheduler.worktrees.ensure({ threadId: id, memberId: member.id, projectRoot: workCwd, sessionId: member.session_id });
      if (!current()) return;
      workCwd = wtBinding.worktreePath;
      task.worktree_id = wtBinding.id;
      Object.assign(member, { isolated: true, worktree_id: wtBinding.id, worktree_path: wtBinding.worktreePath });
      scheduler.store.bind(id, member.id, { isolated: true, worktree_id: wtBinding.id, worktree_path: wtBinding.worktreePath });
    }
    // 同一底层会话内安全复用未变更长附件内容，原始 id 保留在 sent 中以支持重试重建
    if (!api && task.phase === 'work' && member.session_id && ['codex', 'pi', 'acp'].includes(member.driver)) {
      const earlier = run.tasks.filter((/** @type {any} */ p) => p.status === 'completed' && p.member_id === member.id && p.session_id === member.session_id);
      materials = materials.map((/** @type {any} */ a) => (
        a.text?.length > 512 &&
        x.attachments.filter((/** @type {any} */ v) => v.name === a.name).length === 1 &&
        earlier.some((/** @type {any} */ p) => p.sent?.some((/** @type {any} */ b) => b.id === a.id))
          ? { ...a, reuse: true }
          : a
      ));
    }
    const isCurrentAttempt = () => current() && !ctrl.signal.aborted;
    /** @type {Record<string, any>} */
    const ctx = {
      member: { ...member },
      connection,
      phase: task.phase,
      title: task.title,
      signal: ctrl.signal,
      runId: run.id,
      taskId: task.id,
      attemptId,
      recoverText,
      onRecover: () => {
        if (!isCurrentAttempt()) return;
        delete task.reusedChars;
        delete task.reusedCount;
      },
      text,
      materials,
      bind: (/** @type {any} */ binding) => {
        if (ctrl.signal.aborted || !isCurrentAttempt()) return;
        const merged = wtBinding ? { ...binding, isolated: true, worktree_id: wtBinding.id, worktree_path: wtBinding.worktreePath } : binding;
        if (merged.session_id) {
          Object.assign(member, merged);
          task.session_id = merged.session_id;
          task.driver = merged.driver;
          scheduler.store.bind(id, member.id, merged);
          scheduler.save(run, task);
        }
      },
      reportUsage: (/** @type {any} */ usage) => { if (usage && isCurrentAttempt()) task.usage = usage; },
      control: (/** @type {any} */ c) => { if (isCurrentAttempt()) tc.control = c; },
      event: (/** @type {any} */ data) => { if (isCurrentAttempt() && !ctrl.signal.aborted) scheduler.event(run, task, { ...data, attempt_id: attemptId }); },
      ask: (/** @type {any} */ req) => (isCurrentAttempt() ? scheduler.ask(x, task, req, tc) : Promise.resolve(false)),
    };
    if (api) {
      ctx.approvedContext = includeContext ? scheduler.history(id, member) : [];
      ctx.bind({ session_id: member.session_id || uid('chat'), driver: 'api' });
    } else {
      const cfg = scheduler.store.getStudioConfig();
      const approval = effectiveApproval(member, t, cfg);
      const allowedDirs = wtBinding ? [workCwd] : Array.isArray(t.workspaces) && t.workspaces.length ? t.workspaces : [workCwd];
      Object.assign(ctx, {
        cwd: workCwd,
        permission: run.permission,
        approval,
        allowedDirs,
        sessionDir: path.join(scheduler.store.dataDir, 'sessions', member.id),
        history: ['acp', 'antigravity'].includes(member.kind) ? JSON.stringify(scheduler.history(id, member)).slice(-24000) : '',
      });
    }
    ctrl.signal.throwIfAborted();
    task.step = '等待成员回复';
    scheduler.save(run, task);
    task.invoked = true;
    task.addedChars = api ? 0 : ['plan', 'direct', 'work', 'clarify'].includes(task.phase) ? Math.max(0, text.length - task.instruction.length) : text.length;
    if (!api && ['plan', 'work'].includes(task.phase)) task.sent = materials.map(describe);
    if (materials.some((/** @type {any} */ a) => a.reuse)) {
      task.reusedCount = materials.filter((/** @type {any} */ a) => a.reuse).length;
      task.reusedChars = materials.reduce((/** @type {number} */ n, /** @type {any} */ a) => n + (a.reuse ? a.text.length : 0), 0);
    }
    const res = await scheduler.execute(ctx);
    if (!current()) return;
    ctrl.signal.throwIfAborted();
    check(res?.text?.trim(), '成员没有返回有效答复');
    task.result = res.text.trim();
    task.actualModel = res.actualModel || '';
    task.actualEffort = res.actualEffort || '';
    task.files = [...new Set([...task.files, ...(res.files || [])])].slice(-200);
    if (res.diff) task.diff = res.diff;
    if (res.usage) task.usage = res.usage;
    if (task.usage && scheduler.usageLedger) {
      try {
        scheduler.usageLedger.record({
          threadId: id,
          connectionId: member.connection_id,
          connectionName: connection.name || member.name,
          kind: member.kind,
          model: task.actualModel || member.model,
          usage: task.usage,
          pricing: connection.pricing || null,
        });
      } catch {}
    }
    if (scheduler.artifacts && task.files?.length) {
      try {
        const roots = wtBinding ? [wtBinding.worktreePath] : t.workspaces?.length ? t.workspaces : [t.workspace || scheduler.store.defaultWorkspace];
        const synced = scheduler.artifacts.syncTouchedFiles(id, roots, task.files, {
          source: 'agent',
          runId: run.id,
          taskId: task.id,
          memberName: member.name,
        });
        if (synced.length) {
          task.artifact_ids = synced.map((/** @type {any} */ a) => a.id);
          scheduler.publish('artifacts', id, { artifacts: scheduler.artifacts.list(id) });
        }
      } catch {}
    }
    if ((res.actualModel && res.actualModel !== task.model) || (res.actualEffort && res.actualEffort !== task.effort)) run.changed = true;
    const blocked = !api && task.phase === 'work' && /^【受阻】\s*(\S[\s\S]*)$/u.exec(task.result);
    if (blocked) {
      task.status = 'blocked';
      task.error = safeText(blocked[1], 6000);
      task.step = '成员报告受阻 · ' + label(task.error);
      scheduler.event(run, task, { kind: 'blocked', title: '成员报告受阻', output: task.error });
    } else {
      task.status = 'completed';
      task.step = '已完成';
    }
  } catch (/** @type {any} */ e) {
    if (!current()) return;
    task.status = ctrl.signal.aborted ? 'cancelled' : isQuotaError(e) ? 'quota' : 'failed';
    if (e.recoverable || e.code === 'session_corrupt') task.recoverable = true;
    task.error = ctrl.signal.aborted
      ? (task.driver === 'desktop' ? '已停止跟踪，请在旧版 Antigravity 中确认执行状态' : '已停止')
      : safeText(e.message, 6000);
    scheduler.event(run, task, { kind: 'error', title: task.error.slice(0, 160), output: task.error, status: task.status });
  } finally {
    attemptRecord.ended_at = now();
    if (!current()) {
      attemptRecord.status = 'cancelled';
      return;
    }
    task.ended_at = attemptRecord.ended_at;
    attemptRecord.status = task.status;
    if (task.error) attemptRecord.error = task.error.slice(0, 200);
    x.tasks.delete(task.id);
    scheduler.save(run, task);
  }
}
