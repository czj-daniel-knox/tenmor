// @ts-check
import path from 'node:path';
import { check, validId, read, write, uid, now } from '../../../shared/io.mjs';
import { dropSession } from '../../../adapters/local.mjs';
import { isManagedWorker } from '../../../adapters/mcp-guard.mjs';
import { evaluateExecutionGate } from '../access-gate.mjs';
import { openCodexDesktopThread, queueCodexFollowup } from '../../../plugin/server/runners.mjs';
import { listCodexSessions, findCodexSessionByIdOrQuery } from '../../../plugin/server/codex-watcher.mjs';

/**
 * 成员调度、协作执行、审批/撤回/交接、侧边追问及 Codex 会话监听路由。
 * @param {any} deps
 * @returns {Record<string, (ctx: any) => any>}
 */
export function collabRoutes(deps) {
  const { store, events, registry, scheduler: s, usageLedger, watcher, helpers } = deps;
  const { broadcast, watches } = helpers;
  const sideJobs = new Map();
  /** @param {string} tid */
  const sideFile = (tid) => path.join(store.dataDir, 'runs', validId(tid), 'side-chat.json');
  /** @param {string} tid */
  const readSide = (tid) => read(sideFile(tid), { items: [], selection: null, member_id: '' });
  /**
   * @param {string} tid
   * @param {any} data
   */
  const writeSide = (tid, data) => write(sideFile(tid), data);

  return {
    members({ thread }) {
      const data = thread();
      return {
        lead_id: data.lead_id,
        participants: data.participants.map((/** @type {any} */ { id, name, kind, model, effort }) => ({ id, name, kind, model, effort, local: kind !== 'api' })),
      };
    },
    member({ id, b, thread }) {
      const p = thread().participants.find((/** @type {any} */ m) => m.id === b.member_id);
      const result = store.member(id, { ...b, id: b.member_id }, registry.list(), s.busy(id));
      if (p && (b.action === 'remove' || b.reset)) dropSession(p.id);
      return broadcast(id, result);
    },
    dispatch({ id, b, thread }) {
      check(!isManagedWorker() && !(Number(b.recursion_depth) > 0), '受管理的子 Agent 会话禁止递归调用协作室派单', 403);
      const target = thread().participants.find((/** @type {any} */ v) => v.id === b.target);
      check(target && target.kind !== 'api', '请明确指定本次会话的本地成员');
      check(!s.busy(id), '会话正在执行，请在协作室定向插话');
      return s.send(id, { target: target.id, text: b.text, origin: 'mcp' });
    },
    'mcp.claim'({ b }) {
      check(!isManagedWorker() && !(Number(b.recursion_depth) > 0), '受管理的子 Agent 会话禁止递归调用协作室派单', 403);
      const tid = b.id ? validId(b.id) : '';
      check(tid, '缺少会话标识');
      return s.claimExternal(tid, { owner: String(b.owner || 'mcp'), title: String(b.title || '') });
    },
    'mcp.release'({ b }) {
      const tid = b.id ? validId(b.id) : '';
      if (tid) s.releaseExternal(tid, String(b.claim_id || ''));
      return { ok: true };
    },
    status({ thread }) {
      return s.runs(thread().thread_id).slice(0, 5);
    },
    send({ id, b }) {
      return s.send(id, {
        text: b.text,
        target: b.target,
        attachments: b.attachments,
        quotes: b.quotes,
        task_id: b.task_id,
        memo: b.memo,
        sync: b.sync,
        includeContext: b.includeContext,
        ignore_mention: b.ignore_mention,
        client_id: b.client_id,
      });
    },
    stop({ id, b }) {
      return s.stop(id, b.task_id);
    },
    recall({ id, b }) {
      return s.recall(id, b.message_id || '');
    },
    edit({ id, b }) {
      return s.edit(id, b.follow_id, b);
    },
    resend({ id, b }) {
      return s.resend(id, b.follow_id);
    },
    retry({ id, b }) {
      return s.retry(id, b.task_id);
    },
    detail({ id, b }) {
      return s.detail(id, b.task_id, { limit: b.limit, before: b.before });
    },
    'run.signoff'({ b, thread }) {
      return s.signoffRun(thread().thread_id, b.run_id, { status: b.status || 'approved', note: b.note || '', versionIds: b.version_ids || [] });
    },
    answer({ id, b }) {
      return s.answer(id, b.task_id, { ...b, id: b.request_id });
    },
    'pending.list'() {
      return s.pendingAttention();
    },
    'handoff.prepare'({ b, thread }) {
      return s.handoffPacket(thread().thread_id, b.task_id);
    },
    'side.list'({ thread }) {
      return readSide(thread().thread_id);
    },
    'side.clear'({ thread }) {
      const tid = thread().thread_id;
      sideJobs.get(tid)?.abort();
      const emptyState = { items: [], selection: null, member_id: '' };
      writeSide(tid, emptyState);
      return emptyState;
    },
    async 'side.ask'({ b, thread, project, projectDirs }) {
      const cur = thread();
      const tid = cur.thread_id;
      check(!sideJobs.has(tid), '侧边追问正在执行，请稍后再试', 409);
      const questionText = String(b.text || '').trim();
      check(questionText && questionText.length <= 20000, '请输入侧边提问内容');
      const state = b.reset ? { items: [], selection: null, member_id: '' } : readSide(tid);
      const sel = b.selection && typeof b.selection === 'object' && String(b.selection.excerpt || '').trim()
        ? {
            message_id: String(b.selection.message_id || '').slice(0, 80),
            author: String(b.selection.author || '').trim().slice(0, 48),
            excerpt: String(b.selection.excerpt).trim().slice(0, 2400),
            comment: String(b.selection.comment || '').trim().slice(0, 600),
          }
        : Object.hasOwn(b, 'selection')
          ? null
          : state.selection;
      check(!b.member_id || cur.participants.some((/** @type {any} */ p) => p.id === b.member_id), '侧问成员已变更，请重新选择', 409);
      const targetMember = cur.participants.find((/** @type {any} */ p) => p.id === (b.member_id || state.member_id || cur.lead_id))
        || cur.participants.find((/** @type {any} */ p) => p.id === cur.lead_id)
        || cur.participants[0];
      check(targetMember, '当前会话没有可用成员');
      const connection = registry.get(targetMember.connection_id);
      check(connection && !connection.disabled, '所选成员连接不可用');
      const historyPairs = [];
      for (let i = 0; i < state.items.length; i += 1) {
        const it = state.items[i];
        if (it.role === 'user' && state.items[i + 1]?.role === 'assistant') {
          historyPairs.push({ question: it.text, answer: state.items[i + 1].text });
        }
      }
      const recentHistory = historyPairs.slice(-4);
      const gate = evaluateExecutionGate({
        entry: 'side',
        member: targetMember,
        connection,
        thread: cur,
        config: store.getStudioConfig(),
        permission: 'read-only',
        phase: 'direct',
        origin: 'side',
        hasExcerpt: Boolean(sel?.excerpt),
        hasSideHistory: recentHistory.length > 0,
      });
      check(gate.allowed, gate.note, 403);
      if (gate.needMaterialConfirm && b.confirm_external !== true) {
        /** @type {any} */
        const err = new Error(`向外部 API 服务「${targetMember.name}」发送侧边追问将附带选中原文或前文上下文，请先确认外发内容`);
        err.status = 409;
        err.code = 'confirm_required';
        err.meta = {
          member_id: targetMember.id,
          member_name: targetMember.name,
          service: connection.url || '',
          model: targetMember.model || '',
          has_excerpt: Boolean(sel?.excerpt),
          history_turns: recentHistory.length,
          excerpt_preview: sel?.excerpt ? sel.excerpt.slice(0, 300) : '',
        };
        throw err;
      }
      const contextLines = [
        '【侧边快速追问 · 严格只读模式】',
        '这是用户在阅读对话时发起的侧边独立提问。请直接、清晰、简洁地解答问题，严禁修改任何项目文件或执行写操作命令。',
        sel?.excerpt ? `\n【用户选中的原文片段${sel.author ? '（来自 ' + sel.author + '）' : ''}】\n${sel.excerpt}` : '',
        sel?.comment ? `【用户附注】${sel.comment}` : '',
        recentHistory.length && !gate.isApi ? `\n【本次侧边追问前文】\n${recentHistory.map((p) => `问：${p.question}\n答：${p.answer.slice(0, 800)}`).join('\n\n')}` : '',
        `\n【用户当前问题】\n${questionText}`,
      ].filter(Boolean).join('\n');
      const controller = new AbortController();
      const sideMember = { ...targetMember, id: uid('side'), session_id: '', driver: targetMember.driver === 'desktop' ? 'desktop' : '' };
      const isApi = gate.isApi;
      const ctx = {
        member: sideMember,
        connection,
        phase: 'direct',
        title: '侧边追问',
        signal: controller.signal,
        runId: uid('sr'),
        taskId: uid('st'),
        text: contextLines,
        materials: [],
        bind: () => {},
        reportUsage: () => {},
        control: () => {},
        event: () => {},
        ask: async () => false,
        ...(isApi
          ? { approvedContext: recentHistory }
          : {
              cwd: project(),
              permission: gate.effectivePermission,
              approval: 'ask',
              allowedDirs: projectDirs(),
              sessionDir: path.join(store.dataDir, 'sessions', 'side-' + tid),
              history: '',
            }),
      };
      let res;
      sideJobs.set(tid, controller);
      try {
        res = await s.execute(ctx);
        controller.signal.throwIfAborted();
      } finally {
        sideJobs.delete(tid);
      }
      const answerText = String(res?.text || '').trim();
      check(answerText, '成员未返回有效答复');
      if (res?.usage && usageLedger) {
        try {
          usageLedger.record({
            threadId: tid,
            connectionId: targetMember.connection_id,
            connectionName: connection.name || targetMember.name,
            kind: targetMember.kind,
            model: res?.actualModel || targetMember.model,
            usage: res.usage,
            pricing: connection.pricing || null,
          });
        } catch {}
      }
      const userEntry = { id: uid('sm'), role: 'user', text: questionText, at: now() };
      const botEntry = {
        id: uid('sm'),
        role: 'assistant',
        text: answerText,
        member_id: targetMember.id,
        member_name: targetMember.name,
        member_kind: targetMember.kind,
        model: res?.actualModel || targetMember.model || '',
        readOnlyEnforced: gate.readOnlyEnforced,
        at: now(),
      };
      const nextState = { selection: sel || null, member_id: targetMember.id, items: [...state.items, userEntry, botEntry].slice(-40) };
      writeSide(tid, nextState);
      return nextState;
    },
    'codex.open'({ b }) {
      const result = openCodexDesktopThread(b.session_id);
      check(result.opened, result.error || '无法打开此 Codex 会话');
      return { ok: true };
    },
    'codex.sessions'() {
      return listCodexSessions({ limit: 32 }).map(({ rollout_path, ...session }) => session);
    },
    'watch.list'() {
      return watches();
    },
    'watch.add'({ id, b, thread }) {
      const session = check(findCodexSessionByIdOrQuery(b.session_id), '找不到 Codex 会话');
      check(session.id === b.session_id, '请从列表中选择原会话');
      const mode = b.handoff ? 'handoff' : 'sync_only';
      const existing = store.listWatches({ onlyActive: true }).find((/** @type {any} */ w) => w.codex_session_id === session.id && w.mode === mode && w.thread_id === id);
      store.upsertWatch({
        watch_id: existing?.watch_id,
        thread_id: thread().thread_id,
        codex_session_id: session.id,
        codex_title: session.title,
        cwd: session.cwd,
        rollout_path: session.rollout_path,
        mode,
        status: 'watching',
        baseline_turn_id: session.last_complete_turn_id || '',
        followup_prompt: b.text || '',
      });
      events.publish('watches', '', { watches: watches() });
      return watches();
    },
    async 'watch.send'({ id, b, thread }) {
      const w = check(store.getWatch(b.watch_id), '找不到监听任务');
      check(w.thread_id === id, '请在所属会话中补充');
      check(thread().permission_mode === 'workspace-write', '外部原会话不能强制应用本会话的只读或工作树限制，未发送');
      check(w.status === 'watching', '该跟踪已结束，请在原会话中确认状态');
      const result = await queueCodexFollowup({ sessionId: w.codex_session_id, cwd: w.cwd, message: b.text });
      check(result.ok, result.error || '未能送达');
      return { status: 'engine_queue' };
    },
    'watch.cancel'({ b }) {
      check(store.getWatch(b.watch_id), '监听任务不存在');
      store.upsertWatch({ watch_id: b.watch_id, status: 'cancelled' });
      events.publish('watches', '', { watches: watches() });
      return watches();
    },
    async 'watch.checkReport'({ b }) {
      if (!b.dryRun) store.migrate(registry.list());
      const report = await watcher.checkAll({ watchId: b.watchId || '', dryRun: b.dryRun === true });
      if (!b.dryRun) events.publish('watches', '', { watches: watches() });
      return { checked: report.checked, triggered: report.triggered.map((/** @type {any} */ { dispatch }) => ({ dispatch })) };
    },
    async 'watch.check'({ b }) {
      await watcher.checkAll({ watchId: b.watch_id || '' });
      events.publish('watches', '', { watches: watches() });
      return watches();
    },
  };
}
