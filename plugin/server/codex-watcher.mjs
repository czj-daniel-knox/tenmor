import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { extractGitChangedFiles } from './runners.mjs';

// 零额度本地只读监听器：跟踪本机现有 Codex 桌面端/CLI 任务，正常完成后自动汇总并唤醒 Antigravity

const TAIL_READ_BYTES = 256 * 1024; // 仅读文件末尾 256KB，毫秒级解析且不加载十几 MB 全文件

function cleanWinPath(raw) {
  return String(raw || '').replace(/^\\\\\?\\/, '').trim();
}

export function getCodexHome() {
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

// 只读扫描 rollout-*.jsonl 文件末尾，精准识别运行中 / 正常完成 / 报错限流中断
export function inspectCodexRolloutTail(rolloutPath) {
  const empty = {
    exists: false,
    file_size: 0,
    mtime_iso: '',
    state: 'unknown', // running | completed | failed | idle | unknown
    last_complete_turn_id: '',
    last_complete_ts: '',
    last_agent_message: '',
    last_error: '',
    duration_ms: null,
    rate_limited: false,
  };
  if (!rolloutPath || !fs.existsSync(rolloutPath)) return empty;

  try {
    const stat = fs.statSync(rolloutPath);
    const size = stat.size;
    const readLen = Math.min(size, TAIL_READ_BYTES);
    const startPos = Math.max(0, size - readLen);
    const buf = Buffer.alloc(readLen);
    const fd = fs.openSync(rolloutPath, 'r');
    try {
      fs.readSync(fd, buf, 0, readLen, startPos);
    } finally {
      fs.closeSync(fd);
    }

    let text = buf.toString('utf8');
    if (startPos > 0) {
      const nl = text.indexOf('\n');
      if (nl >= 0) text = text.slice(nl + 1);
    }

    const lines = text.split(/\r?\n/).filter(Boolean);
    let lastStartedIdx = -1;
    let lastCompleteIdx = -1;
    let lastAbortedIdx = -1;
    let lastCompletePayload = null;
    let lastCompleteTs = '';
    let lastAbortReason = '';
    let lastAgentTextFallback = '';

    lines.forEach((line, idx) => {
      if (!line.startsWith('{')) return;
      try {
        const evt = JSON.parse(line);
        if (evt.type === 'event_msg' && evt.payload) {
          const p = evt.payload;
          if (p.type === 'task_started' || p.type === 'turn_started') {
            lastStartedIdx = idx;
          } else if (p.type === 'task_complete') {
            lastCompleteIdx = idx;
            lastCompletePayload = p;
            lastCompleteTs = evt.timestamp || p.completed_at || '';
          } else if (p.type === 'turn_aborted' || p.type === 'error') {
            lastAbortedIdx = idx;
            lastAbortReason = String(p.reason || p.message || p.error || 'turn_aborted').slice(0, 300);
          }
        } else if (evt.type === 'response_item' && evt.payload?.type === 'agent_message') {
          const c = evt.payload.content;
          if (typeof c === 'string' && c.trim()) {
            lastAgentTextFallback = c.trim();
          } else if (Array.isArray(c)) {
            const joined = c
              .map((part) => (typeof part === 'string' ? part : part?.text || ''))
              .filter(Boolean)
              .join('\n')
              .trim();
            if (joined) lastAgentTextFallback = joined;
          }
        }
      } catch {
        // 忽略截断行或非 JSON 行
      }
    });

    const errVal = lastCompletePayload?.error
      ? typeof lastCompletePayload.error === 'string'
        ? lastCompletePayload.error
        : JSON.stringify(lastCompletePayload.error)
      : '';

    const lastMsg = String(lastCompletePayload?.last_agent_message || lastAgentTextFallback || '').trim().slice(0, 2200);
    const combinedErr = (errVal || (lastAbortedIdx > lastCompleteIdx ? lastAbortReason : '')).slice(0, 400);
    const rateLimited = /usage_limit|rate.?limit|quota|429|limit/i.test(combinedErr);

    let state = 'idle';
    if (lastStartedIdx > lastCompleteIdx && lastStartedIdx > lastAbortedIdx) {
      // 若最近 10 分钟内还在写文件且有未结束的 task_started，判定为运行中
      state = Date.now() - stat.mtimeMs < 10 * 60 * 1000 ? 'running' : 'idle';
    } else if (lastCompleteIdx >= 0 && lastCompleteIdx >= lastAbortedIdx) {
      state = errVal ? 'failed' : 'completed';
    } else if (lastAbortedIdx > lastCompleteIdx) {
      state = 'failed';
    } else if (Date.now() - stat.mtimeMs < 30 * 1000) {
      state = 'running';
    }

    return {
      exists: true,
      file_size: size,
      mtime_iso: stat.mtime.toISOString(),
      state,
      last_complete_turn_id: String(lastCompletePayload?.turn_id || ''),
      last_complete_ts: String(lastCompleteTs || ''),
      last_agent_message: lastMsg,
      last_error: combinedErr,
      duration_ms: typeof lastCompletePayload?.duration_ms === 'number' ? lastCompletePayload.duration_ms : null,
      rate_limited: rateLimited,
    };
  } catch (err) {
    return { ...empty, last_error: `读取 rollout 失败: ${err.message}` };
  }
}

// 只读列出本机 ~/.codex/state_5.sqlite 中的现有 Codex 任务（过滤内部 subagent 与已归档线程）
export function listCodexSessions({ limit = 20, includeSubagents = false, codexHome = getCodexHome() } = {}) {
  const dbPath = path.join(codexHome, 'state_5.sqlite');
  if (!fs.existsSync(dbPath)) return [];

  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const whereClause = includeSubagents
      ? 'archived = 0'
      : "archived = 0 AND (source IS NULL OR source NOT LIKE '{\"subagent\"%')";
    const rows = db
      .prepare(
        `SELECT id, rollout_path, created_at, updated_at, source, cwd, title, name, preview, model, reasoning_effort
         FROM threads
         WHERE ${whereClause}
         ORDER BY updated_at DESC
         LIMIT ?`,
      )
      .all(Math.max(1, Math.min(50, Number(limit) || 20)));

    return rows.map((r) => {
      const rolloutPath = cleanWinPath(r.rollout_path);
      const tail = inspectCodexRolloutTail(rolloutPath);
      const displayTitle = String(r.name || r.title || r.preview || '(无标题会话)').replace(/\s+/g, ' ').trim().slice(0, 90);
      const updatedIso = r.updated_at ? new Date(Number(r.updated_at) * 1000).toISOString() : tail.mtime_iso;
      return {
        id: String(r.id),
        title: displayTitle,
        cwd: cleanWinPath(r.cwd),
        source: String(r.source || ''),
        model: String(r.model || ''),
        reasoning_effort: String(r.reasoning_effort || ''),
        updated_at: updatedIso,
        rollout_path: rolloutPath,
        state: tail.state,
        last_complete_turn_id: tail.last_complete_turn_id,
        last_error: tail.last_error,
        rate_limited: tail.rate_limited,
      };
    });
  } catch {
    return [];
  } finally {
    try {
      db?.close();
    } catch {
      // 忽略关闭异常
    }
  }
}

export function findCodexSessionByIdOrQuery(idOrQuery, { codexHome = getCodexHome() } = {}) {
  const q = String(idOrQuery || '').trim();
  if (!q) return null;
  const sessions = listCodexSessions({ limit: 50, includeSubagents: true, codexHome });
  const exact = sessions.find((s) => s.id === q || s.id.startsWith(q));
  if (exact) return exact;
  const lower = q.toLowerCase();
  return sessions.find((s) => s.title.toLowerCase().includes(lower) || s.cwd.toLowerCase().includes(lower)) || null;
}

export class CodexWatchManager {
  constructor(store, { pollIntervalMs = 5000, codexHome = getCodexHome() } = {}) {
    this.store = store;
    this.pollIntervalMs = pollIntervalMs;
    this.codexHome = codexHome;
    this.timer = null;
    this.checking = false;
  }

  start() {
    if (this.timer) return;
    // 仅在存在活跃 watch 时才读磁盘，空闲时零磁盘 I/O、零模型消耗
    this.timer = setInterval(() => {
      const active = this.store.listWatches({ onlyActive: true });
      if (active.length === 0) return;
      this.checkAll({ dryRun: false }).catch(() => {});
    }, this.pollIntervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async checkAll({ watchId = '', dryRun = false } = {}) {
    if (this.checking) return { checked: 0, triggered: [] };
    this.checking = true;
    const triggered = [];
    let checked = 0;

    try {
      const watches = this.store
        .listWatches({ onlyActive: true })
        .filter((w) => !watchId || w.watch_id === watchId);

      for (const w of watches) {
        checked += 1;
        const tail = inspectCodexRolloutTail(w.rollout_path);
        const nowIso = new Date().toISOString();

        // 判定条件：
        // 1) 出现了新的正常 task_complete（turn_id 不同于基线且无 error）
        // 2) 或者用户创建 watch 时显式允许立即对已完成任务触发（trigger_if_already_completed）
        const hasNewCleanCompletion =
          tail.state === 'completed' &&
          !tail.last_error &&
          Boolean(tail.last_complete_turn_id) &&
          (tail.last_complete_turn_id !== w.baseline_turn_id || (w.trigger_if_already_completed && !w.triggered_turn_id));

        if (!hasNewCleanCompletion) {
          if(dryRun) continue;
          const nextState = tail.rate_limited ? 'waiting_quota_reset' : tail.state;
          const prevState = w.last_codex_state;
          this.store.upsertWatch({
            watch_id: w.watch_id,
            last_codex_state: nextState,
            last_checked_at: nowIso,
            last_error: tail.last_error || '',
          });

          // 首次监测到限额中断时在协作室发一条温和提示，继续等待 Codex Auto Resume 续跑
          if (tail.rate_limited && prevState !== 'waiting_quota_reset' && w.thread_id) {
            this.store.appendMessage(w.thread_id, {
              sender: 'system',
              role: 'system',
              kind: 'note',
              session_id: w.codex_session_id,
              title: 'Codex 触及限额，监听器继续等待续跑',
              summary: `检测到被跟踪任务「${w.codex_title}」因额度/限流暂停，监听器将继续保持零消耗等待，直至 Codex 恢复并真正完成任务后再交棒给 Antigravity。`,
              status: 'warning',
            });
          }
          continue;
        }

        // 真正完成！抓取改动文件与精简摘要
        const git = extractGitChangedFiles(w.cwd);
        const codexSummary = tail.last_agent_message || 'Codex 已完成当前任务（未检测到独立文本摘要，请结合 git diff 核验）。';
        if(!this.relay) throw new Error('跟踪任务必须由共享后台接管');
        const receipt=await this.relay(w,tail,codexSummary,git,dryRun);
        if(receipt)triggered.push(receipt);
      }
    } finally {
      this.checking = false;
    }

    return { checked, triggered };
  }
}
