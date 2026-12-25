import fs from 'node:fs';
import path from 'node:path';
import { read, write, append, lines, validId, uid, now, check } from '../../shared/io.mjs';

function compactRequest(req) {
  if (!req || typeof req !== 'object') return undefined;
  return {
    id: req.id || '',
    type: req.type || '',
    title: req.title || '',
    detail: req.detail ? String(req.detail).slice(0, 1200) : '',
    command: req.command ? String(req.command).slice(0, 2000) : '',
    impact: req.impact || '',
    options: Array.isArray(req.options) ? req.options.slice(0, 8) : undefined,
    service: req.service || '',
    model: req.model || '',
    text: req.text ? String(req.text).slice(0, 2000) : undefined,
    wanted: Array.isArray(req.wanted) ? req.wanted : undefined,
    available: Array.isArray(req.available) ? req.available : undefined,
    preselected: Array.isArray(req.preselected) ? req.preselected : undefined,
    includeContext: req.includeContext === true,
    canRemember: Boolean(req.canRemember && req.scopeKey),
    scopeKey: req.scopeKey || '',
  };
}

export function brief(task) {
  const {
    id, run_id, member_id, name, kind, model, effort, actualModel, actualEffort,
    title, step, phase, status, started_at, updated_at, ended_at, created_at, files, usage,
  } = task;
  return {
    id, run_id, member_id, name, kind, model, effort, actualModel, actualEffort,
    title, step, phase, status, started_at, updated_at, ended_at, created_at, files, usage,
    number: task.number,
    artifact_ids: task.artifact_ids,
    attempt_id: task.attempt_id,
    integratedReview: task.integratedReview,
    canMergeReview: task.canMergeReview,
    usedContext: task.usedContext,
    audit: task.audit ? { mode: task.audit.mode, at: task.audit.at, attachments: task.audit.attachments?.length || 0 } : undefined,
    worktree_id: task.worktree_id || '',
    attention: task.request?.type || '',
    requestTitle: task.request?.title || '',
    request: status === 'attention' ? compactRequest(task.request) : undefined,
    error: task.error?.slice(0, 200),
    recoverable: Boolean(task.recoverable),
    issuesCount: task.issues?.length || 0,
    commandsRun: task.metrics?.commandsRun || 0,
    commandsFailed: task.metrics?.commandsFailed || 0,
  };
}

/**
 * 基于真实执行事件、独立终审命令与人工验收汇总三段式交付证据卡（不凭模型口头自述判通过）。
 * 拆分为三段独立状态：execution_state（任务执行）/ review_state（主控审阅）/ verification_state（实际验收）。
 */
export function buildEvidence(run) {
  const allTasks = run.tasks || [];
  const work = allTasks.filter((t) => ['work', 'direct', 'clarify'].includes(t.phase));
  const pool = work.length ? work : allTasks;
  const verifyTasks = allTasks.filter((t) => t.phase === 'verify');
  const verifyTask = allTasks.findLast((t) => t.phase === 'verify' || t.integratedReview);

  let completed = 0;
  let failed = 0;
  let blocked = 0;
  let commandsRun = 0;
  let commandsFailed = 0;
  let verifyCommandsRun = 0;
  let verifyCommandsFailed = 0;
  let issuesCount = 0;
  const files = new Set();
  const unverified = [];
  const checks = [];

  for (const t of pool) {
    if (t.status === 'completed') completed += 1;
    else if (t.status === 'blocked') {
      blocked += 1;
      unverified.push(`${t.name} · ${t.title}（受阻）`);
    } else if (['failed', 'quota', 'cancelled', 'declined', 'paused'].includes(t.status)) {
      failed += 1;
      unverified.push(`${t.name} · ${t.title}（${t.status}）`);
    } else if (t.status === 'queued') {
      unverified.push(`${t.name} · ${t.title}（等待执行）`);
    } else {
      unverified.push(`${t.name} · ${t.title}（进行中）`);
    }
    for (const f of t.files || []) files.add(f);
    const tCmdRun = t.metrics?.commandsRun || 0;
    const tCmdFail = t.metrics?.commandsFailed || 0;
    commandsRun += tCmdRun;
    commandsFailed += tCmdFail;
    if (tCmdRun > 0) {
      checks.push({
        id: `cmd-${t.id}`,
        task_id: t.id,
        attempt_id: t.attempt_id || '',
        label: `${t.name} 执行命令检查（${tCmdRun - tCmdFail}/${tCmdRun} 通过）`,
        required: true,
        source: 'command',
        status: tCmdFail > 0 ? 'failed' : 'passed',
        updated_at: t.ended_at || t.updated_at || now(),
      });
    }
    if (t.issues?.length) {
      issuesCount += t.issues.length;
      for (const issue of t.issues.slice(0, 3)) unverified.push(`${t.name}：${issue}`);
    }
  }

  // 关键修复（P0）：独立 verify 阶段的命令失败与异常必须纳入汇总，绝不能静默漏掉！
  for (const vt of verifyTasks) {
    for (const f of vt.files || []) files.add(f);
    const vRun = vt.metrics?.commandsRun || 0;
    const vFail = vt.metrics?.commandsFailed || 0;
    verifyCommandsRun += vRun;
    verifyCommandsFailed += vFail;
    if (pool.includes(vt)) continue;
    commandsRun += vRun;
    commandsFailed += vFail;
    if (vRun > 0) {
      checks.push({
        id: `verify-cmd-${vt.id}`,
        task_id: vt.id,
        attempt_id: vt.attempt_id || '',
        label: `主控终审命令核验（${vRun - vFail}/${vRun} 通过）`,
        required: true,
        source: 'command',
        status: vFail > 0 ? 'failed' : 'passed',
        updated_at: vt.ended_at || vt.updated_at || now(),
      });
    }
    if (vt.issues?.length) {
      issuesCount += vt.issues.length;
      for (const issue of vt.issues.slice(0, 3)) unverified.push(`终审核验：${issue}`);
    }
  }

  if (verifyTask?.integratedReview && verifyTask.phase !== 'verify') {
    verifyCommandsRun += verifyTask.metrics?.commandsRun || 0;
    verifyCommandsFailed += verifyTask.metrics?.commandsFailed || 0;
  }
  if (verifyTask) {
    checks.push({
      id: `review-${verifyTask.id}`,
      task_id: verifyTask.id,
      attempt_id: verifyTask.attempt_id || '',
      label: verifyTask.integratedReview ? '主控合并终审' : '主控独立审阅',
      required: true,
      source: 'review',
      status: verifyTask.status === 'completed'
        ? (verifyCommandsFailed > 0 ? 'failed' : run.checkPending ? 'pending' : 'passed')
        : (['failed', 'cancelled', 'declined'].includes(verifyTask.status) ? 'failed' : 'pending'),
      updated_at: verifyTask.ended_at || verifyTask.updated_at || now(),
    });
  }

  const humanSignoff = run.human_signoff || null;
  if (humanSignoff) {
    checks.push({
      id: `human-${run.id}`,
      label: humanSignoff.status === 'approved' ? '人工审阅已确认交付' : '人工审阅已退回修改',
      required: false,
      source: 'human',
      status: humanSignoff.status === 'approved' ? 'passed' : 'failed',
      detail: humanSignoff.note || '',
      updated_at: humanSignoff.at || now(),
    });
  }

  if (run.checkPending) unverified.push('存在待核实疑点，主 Agent 尚未确认通过');
  if (commandsFailed > 0) unverified.push(`有 ${commandsFailed} 次命令执行失败`);
  if (run.stale_artifacts?.length) unverified.push(`产物 ${run.stale_artifacts.join('、')} 在验收后发生变更，旧验收已失效`);
  if (humanSignoff?.status === 'rejected') unverified.push(`人工验收退回：${humanSignoff.note || '请按意见修订'}`);

  const execution_state = failed > 0 ? 'failed'
    : blocked > 0 ? 'partial'
      : (pool.length > 0 && completed === pool.length) ? 'completed' : 'running';

  const review_state = !verifyTask ? 'not_applicable'
    : verifyTask.status === 'completed'
      ? (verifyCommandsFailed > 0 ? 'failed' : run.checkPending ? 'pending' : 'approved')
      : (['failed', 'cancelled', 'declined'].includes(verifyTask.status) ? 'failed' : 'pending');

  let verification_state = 'unverified';
  if (review_state === 'failed' || commandsFailed > 0 || humanSignoff?.status === 'rejected' || failed > 0) {
    verification_state = 'failed';
  } else if (run.stale_artifacts?.length) {
    verification_state = 'stale';
  } else if (execution_state !== 'completed' || review_state === 'pending' || run.checkPending || blocked > 0 || issuesCount > 0 || run.status !== 'completed') {
    verification_state = 'pending';
  } else if (humanSignoff?.status === 'approved' || commandsRun > 0 || verifyTask?.status === 'completed') {
    verification_state = 'passed';
  } else {
    verification_state = 'unverified';
  }

  const verified = verification_state === 'passed';

  return {
    total_tasks: pool.length,
    completed_tasks: completed,
    failed_tasks: failed,
    blocked_tasks: blocked,
    commands_run: commandsRun,
    commands_failed: commandsFailed,
    verify_commands_run: verifyCommandsRun,
    verify_commands_failed: verifyCommandsFailed,
    files_touched: [...files].slice(0, 40),
    unverified_items: [...new Set(unverified)].slice(0, 10),
    execution_state,
    review_state,
    verification_state,
    checks,
    human_signoff: humanSignoff,
    verified,
  };
}

function overview(run) {
  const {
    id, thread_id, title, created_at, ended_at, updated_at, status, lead_id, error,
    external, from_task, retry_of, strategy, accounting, merged, checkPending,
  } = run;
  return {
    id, thread_id, title, created_at, ended_at, updated_at, status, lead_id, error,
    external, from_task, retry_of, strategy, accounting, merged, checkPending,
    contextFields: run.contextSnapshot?.fields || [],
    evidence: buildEvidence(run),
    tasks: run.tasks.map(brief),
  };
}

export class Journal {
  /** @param {{ store: any, publish?: (type: string, id: string, data?: any) => void }} deps */
  constructor({ store, publish = () => {} }) {
    this.store = store;
    /** @type {(type: string, id: string, data?: any) => void} */
    this.publish = publish;
    this.index = new Map();
    this._pendingSaves = new Map();
  }

  dir(id) { return path.join(this.store.dataDir, 'runs', validId(id)); }
  log(id, task) { return path.join(this.dir(id), 'events', validId(task) + '.jsonl'); }
  file(id, run) { return path.join(this.dir(id), validId(run) + '.json'); }
  getRun(id, rid) { return check(read(this.file(id, rid), null), '轮次不存在', 404); }

  runs(id) {
    if (!this.index.has(id)) {
      const dir = this.dir(id);
      const items = fs.existsSync(dir)
        ? fs.readdirSync(dir).filter((f) => /^r-[\da-f-]+\.json$/.test(f)).map((f) => overview(read(path.join(dir, f), {})))
        : [];
      this.index.set(id, items.sort((a, b) => b.created_at.localeCompare(a.created_at)));
    }
    return this.index.get(id);
  }

  _writeRunNow(run, task = null) {
    const id = run.thread_id;
    const key = id + ':' + run.id;
    const pending = this._pendingSaves.get(key);
    if (pending) {
      clearTimeout(pending.timer);
      this._pendingSaves.delete(key);
    }
    run.updated_at = now();
    if (task) task.updated_at = run.updated_at;
    const list = this.runs(id);
    write(this.file(id, run.id), run);
    const pos = list.findIndex((v) => v.id === run.id);
    const summary = overview(run);
    if (pos < 0) list.unshift(summary);
    else list[pos] = summary;
    this.publish('run', id, { run: summary, task_id: task?.id });
  }

  /**
   * 立即刷盘保存 run（用于状态迁移、审批、任务开始/完成等关键节点）。
   * @param {any} run
   * @param {any} [task]
   */
  save(run, task = null) {
    this._writeRunNow(run, task);
  }

  /**
   * 高频事件节流刷盘（180ms 合并写盘，避免工具高频进度造成严重写放大）。
   */
  scheduleSave(run, task = null, delayMs = 180) {
    const id = run.thread_id;
    const key = id + ':' + run.id;
    run.updated_at = now();
    if (task) task.updated_at = run.updated_at;
    // 立即更新内存摘要索引，保证同步读取最新状态
    const list = this.runs(id);
    const pos = list.findIndex((v) => v.id === run.id);
    const summary = overview(run);
    if (pos < 0) list.unshift(summary);
    else list[pos] = summary;

    const existing = this._pendingSaves.get(key);
    if (existing) {
      existing.run = run;
      existing.task = task || existing.task;
      return;
    }
    const entry = { run, task, timer: null };
    entry.timer = setTimeout(() => {
      this._pendingSaves.delete(key);
      try {
        this._writeRunNow(entry.run, entry.task);
      } catch {
        // 后台节流写盘失败不影响事件循环，下一次关键保存将覆盖重试
      }
    }, delayMs);
    entry.timer.unref?.();
    this._pendingSaves.set(key, entry);
  }

  flushPending() {
    for (const [key, entry] of [...this._pendingSaves]) {
      clearTimeout(entry.timer);
      this._pendingSaves.delete(key);
      try {
        this._writeRunNow(entry.run, entry.task);
      } catch {}
    }
  }

  event(run, task, data) {
    const evt = append(this.log(run.thread_id, task.id), { ...data, id: uid('e'), task_id: task.id, at: now() });
    if (!task.metrics) task.metrics = { commandsRun: 0, commandsFailed: 0 };
    if (evt.kind === 'commandExecution' && evt.status !== 'running') {
      task.metrics.commandsRun += 1;
      if (evt.status === 'failed' || (typeof evt.exit === 'number' && evt.exit !== 0)) {
        task.metrics.commandsFailed += 1;
      }
    }
    if (evt.status === 'failed' && evt.kind !== 'error') {
      task.issues = [
        ...new Set([...(task.issues || []), (evt.title || '工具调用') + ' 失败' + (evt.exit != null ? ' (退出码 ' + evt.exit + ')' : '')]),
      ].slice(-12);
    }
    if (evt.title) task.step = evt.title.slice(0, 180);
    if (evt.files) task.files = [...new Set([...task.files, ...evt.files])].slice(-200);
    // 关键事件（错误/审批/受阻/文件变更）立即刷盘，常规进度走 180ms 合并节流
    const urgent = ['attention', 'error', 'blocked', 'fileChange', 'model'].includes(evt.kind) || evt.status === 'failed';
    if (urgent) this.save(run, task);
    else this.scheduleSave(run, task);
    this.publish('event', run.thread_id, evt);
  }

  /**
   * 为指定轮次记录人工审阅验收结果（适配文档、音视频、设计图等非代码任务交付）。
   */
  signoffRun(id, runId, { status = 'approved', note = '', versionIds = [] } = {}) {
    check(['approved', 'rejected'].includes(status), '无效的验收状态');
    const run = this.getRun(id, runId);
    check(run.status === 'completed', '仅可签收已完成的轮次', 409);
    if (status === 'approved' && this.artifacts) {
      const tracked = new Set(run.tasks.flatMap(t => t.artifact_ids || []));
      const items = this.artifacts.list(id);
      check(Array.isArray(versionIds) && versionIds.every(v => items.some(a => a.current_version_id === v)), '签收版本已过期', 409);
      const selected = items.filter(a => tracked.has(a.id) || versionIds.includes(a.current_version_id));
      check([...tracked].every(aid => selected.some(a => a.id === aid)), '产物已移除，请先核对', 409);
      for (const art of selected) this.artifacts.verifyVersion(art, art.current_version_id);
      versionIds = selected.map(a => a.current_version_id);
    }
    run.human_signoff = {
      status,
      note: String(note || '').trim().slice(0, 1000),
      at: now(),
      ...(Array.isArray(versionIds) && versionIds.length ? { version_ids: versionIds.slice(0, 200) } : {}),
    };
    if (status === 'approved') delete run.stale_artifacts;
    this.save(run);
    return overview(run);
  }

  markRunsStaleForArtifact(id, art) {
    const key = p => process.platform === 'win32' ? p.toLowerCase() : p;
    const target = key(path.resolve(art.root, art.relative));
    for (const item of this.runs(id)) {
      if (item.status !== 'completed') continue;
      const signed = item.evidence?.human_signoff?.version_ids || [];
      const touched = item.tasks.some(t => t.artifact_ids?.length
        ? t.artifact_ids.includes(art.id)
        : (t.files || []).some(f => typeof f === 'string' && key(path.resolve(art.root, f)) === target));
      if (!touched && !art.versions.some(v => signed.includes(v.version_id) || v.source_run_id === item.id)) continue;
      const run = this.getRun(id, item.id);
      if (run.stale_artifacts?.includes(art.relative)) continue;
      run.stale_artifacts = [...(run.stale_artifacts || []), art.relative];
      this.save(run);
    }
  }

  detail(id, tid, { limit = 0, before = 0 } = {}) {
    const summary = check(this.runs(id).find((r) => r.tasks.some((t) => t.id === tid)), '活动不存在', 404);
    const run = this.getRun(id, summary.id);
    const task = run.tasks.find((t) => t.id === tid);
    const followups = this.followups(id).filter((f) => f.task_id === tid || f.bound_task_id === tid);
    const linked = new Set(followups.map((f) => f.next_run_id).filter(Boolean));
    for (const later of this.runs(id).filter((r) => r.from_task === tid && !linked.has(r.id)).reverse()) {
      const source = this.getRun(id, later.id);
      followups.push({
        id: later.id, task_id: tid, status: later.status, text: source.text || later.title,
        next_run_id: later.id, created_at: later.created_at, linked: true,
      });
    }
    const resolved = this.runs(id).find((r) => r.retry_of === tid && r.status === 'completed');
    const jobs = run.tasks.filter((t) => t.phase === 'work');
    const link = (t) => ({ id: t.id, number: t.number, title: t.title, name: t.name, status: t.status, kind: t.kind });
    const inputs = (task.deps || []).map((i) => jobs[i]).filter(Boolean);
    const next = jobs.filter((t) => t.deps?.some((i) => jobs[i] === task));
    const source = run.tasks.find((t) => t.id === (task.parent_task_id || task.clarification?.task_id));
    const questions = run.tasks.filter((t) => t.parent_task_id === tid);
    const review = run.tasks.find((t) => t.id === task.verification_id && t.id !== tid);

    // 游标分页读取任务事件，避免长会话 10MB+ 全量返回卡顿
    const allEvents = lines(this.log(id, tid));
    const totalEvents = allEvents.length;
    const pageLimit = Number(limit) > 0 ? Math.min(500, Math.max(1, Math.floor(Number(limit)))) : 0;
    let events = allEvents;
    let hasMore = false;
    let nextBefore = 0;
    if (pageLimit > 0) {
      const end = Number(before) > 0 ? Math.min(totalEvents, Math.floor(Number(before))) : totalEvents;
      const start = Math.max(0, end - pageLimit);
      events = allEvents.slice(start, end);
      hasMore = start > 0;
      nextBefore = start;
    }

    return {
      ...task,
      verification: task.verification || run.tasks.find((t) => t.id === task.verification_id)?.result,
      constraints: run.constraints || '',
      contextSnapshot: run.contextSnapshot || null,
      evidence: buildEvidence(run),
      dependencies: inputs.map((t) => t.title),
      handoff: {
        inputs: inputs.map(link),
        next: next.map(link),
        source: source && link(source),
        questions: questions.map(link),
        review: review && link(review),
      },
      accounting: run.accounting,
      events,
      events_total: totalEvents,
      events_has_more: hasMore,
      events_next_before: nextBefore,
      followups,
      resolvedBy: resolved?.id,
    };
  }

  /**
   * 汇总全应用跨会话的待处理事项（支持重启后完整还原）。
   */
  pendingAttention() {
    const items = [];
    for (const thread of this.store.listThreads({ includeArchived: false })) {
      const latest = this.runs(thread.thread_id)[0];
      if (!latest) continue;
      for (const task of latest.tasks || []) {
        if (['attention', 'blocked', 'quota', 'failed'].includes(task.status)) {
          items.push({
            thread_id: thread.thread_id,
            thread_title: thread.title,
            run_id: latest.id,
            task_id: task.id,
            member_name: task.name,
            member_kind: task.kind,
            task_title: task.title,
            status: task.status,
            attention: task.attention || '',
            request: task.status === 'attention' ? task.request : undefined,
            detail: task.requestTitle || task.error || task.step || '',
            updated_at: task.updated_at || latest.updated_at,
          });
        }
      }
    }
    return items.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  }

  followups(id) { return read(path.join(this.dir(id), 'followups.json'), []); }

  follow(id, next) {
    const items = this.followups(id);
    const i = items.findIndex((v) => v.id === next.id);
    next.updated_at = now();
    if (i < 0) items.push(next);
    else items[i] = next;
    write(path.join(this.dir(id), 'followups.json'), items);
    this.publish('follow', id, { item: next });
    return next;
  }

  recover() {
    for (const thread of this.store.listThreads({ includeArchived: true })) {
      const id = thread.thread_id;
      for (const r of [...this.runs(id)]) {
        if (!['running', 'attention', 'queued'].includes(r.status)) continue;
        const run = this.getRun(id, r.id);
        run.status = 'paused';
        run.error = '上次服务中断，未自动重发。请检查原会话后再试。';
        for (const task of run.tasks) {
          if (['running', 'attention', 'queued'].includes(task.status)) {
            task.status = 'paused';
            task.step = run.error;
            task.ended_at = now();
            delete task.request;
          }
        }
        this.save(run);
        this.store.finishRound(id, 'paused');
      }
      for (const f of this.followups(id)) {
        if (['sending', 'queued'].includes(f.status)) {
          this.follow(id, { ...f, status: f.status === 'sending' ? 'failed' : 'paused', error: '上次服务中断，未自动重发' });
        }
      }
      const reqFile = path.join(this.dir(id), 'requests.json');
      const reqs = read(reqFile, []);
      let reqDirty = false;
      for (const entry of reqs) {
        if (!entry.result && entry.status !== 'unknown') {
          entry.status = 'unknown';
          entry.error = '上次服务中断，投递结果未知，请核对后再决定是否重发';
          entry.updated_at = now();
          reqDirty = true;
        }
      }
      if (reqDirty) write(reqFile, reqs);
    }
  }
}
