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
 * 基于真实执行事件与任务终态汇总交付证据卡（不凭模型口头自述判通过）。
 */
export function buildEvidence(run) {
  const work = (run.tasks || []).filter((t) => ['work', 'direct', 'clarify'].includes(t.phase));
  const pool = work.length ? work : (run.tasks || []);
  let completed = 0;
  let failed = 0;
  let blocked = 0;
  let commandsRun = 0;
  let commandsFailed = 0;
  const files = new Set();
  const unverified = [];

  for (const t of pool) {
    if (t.status === 'completed') completed += 1;
    else if (t.status === 'blocked') {
      blocked += 1;
      unverified.push(`${t.name} · ${t.title}（受阻）`);
    } else if (['failed', 'quota', 'cancelled', 'declined', 'paused'].includes(t.status)) {
      failed += 1;
      unverified.push(`${t.name} · ${t.title}（${t.status}）`);
    } else {
      unverified.push(`${t.name} · ${t.title}（进行中）`);
    }
    for (const f of t.files || []) files.add(f);
    commandsRun += t.metrics?.commandsRun || 0;
    commandsFailed += t.metrics?.commandsFailed || 0;
    if (t.issues?.length) {
      for (const issue of t.issues.slice(0, 3)) unverified.push(`${t.name}：${issue}`);
    }
  }

  const verifyTask = (run.tasks || []).findLast((t) => t.phase === 'verify' || t.integratedReview);
  const verified = Boolean(
    run.status === 'completed' &&
    (!verifyTask || verifyTask.status === 'completed') &&
    failed === 0 &&
    blocked === 0 &&
    commandsFailed === 0 &&
    !run.checkPending,
  );
  if (run.checkPending) unverified.push('存在待核实疑点，主 Agent 尚未确认通过');
  if (commandsFailed > 0) unverified.push(`有 ${commandsFailed} 次命令执行失败`);

  return {
    total_tasks: pool.length,
    completed_tasks: completed,
    failed_tasks: failed,
    blocked_tasks: blocked,
    commands_run: commandsRun,
    commands_failed: commandsFailed,
    files_touched: [...files].slice(0, 40),
    unverified_items: [...new Set(unverified)].slice(0, 10),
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
  constructor({ store, publish = () => {} }) {
    this.store = store;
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

  detail(id, tid) {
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
      events: lines(this.log(id, tid)),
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
