import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {locked, read, write as atomicWriteJson, lines, validId, check} from '../../shared/io.mjs';

// 共享数据存储管理（Antigravity 与 Codex 双向共用同一数据目录，零数据库依赖）

const MAX_LIST_ITEMS = 12;
const MAX_ITEM_LEN = 220;
const MAX_GOAL_LEN = 500;

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function safeId(raw, fallbackPrefix = 't') {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  if (cleaned) return cleaned;
  return `${fallbackPrefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

function truncateText(text, maxLen) {
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1)}…`;
}

function normalizeList(items, existing = [], replace = false) {
  const base = replace ? [] : Array.isArray(existing) ? existing : [];
  const merged = [...base];
  for (const raw of Array.isArray(items) ? items : []) {
    const val = truncateText(String(raw ?? ''), MAX_ITEM_LEN);
    if (!val) continue;
    if (!merged.includes(val)) merged.push(val);
  }
  return merged.slice(-MAX_LIST_ITEMS);
}

export class CollabStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.threadsFile = path.join(dataDir, 'threads.json');
    this.watchesFile = path.join(dataDir, 'watches.json');
    this.contextsDir = path.join(dataDir, 'contexts');
    this.messagesDir = path.join(dataDir, 'messages');
    this.runtimeFile = path.join(dataDir, 'runtime.json');
    ensureDir(this.dataDir);
    ensureDir(this.contextsDir);
    ensureDir(this.messagesDir);
  }

  // 记录 Antigravity 运行期本地语言服务器连接信息（仅当前用户目录，供 Codex 反向唤醒使用）
  saveAntigravityRuntime({ lsAddress, csrfToken, projectId }) {
    if (!lsAddress || !csrfToken) return;
    atomicWriteJson(this.runtimeFile, {
      ls_address: lsAddress,
      csrf_token: csrfToken,
      project_id: projectId || '',
      updated_at: new Date().toISOString(),
    });
  }

  readAntigravityRuntime() {
    try {
      if (!fs.existsSync(this.runtimeFile)) return null;
      return JSON.parse(fs.readFileSync(this.runtimeFile, 'utf8'));
    } catch {
      return null;
    }
  }

  _readThreadsMap() {
    return read(this.threadsFile, {});
  }

  _writeThreadsMap(map) {
    atomicWriteJson(this.threadsFile, map);
  }

  listThreads({ includeArchived = false } = {}) {
    const map = this._readThreadsMap();
    return Object.values(map)
      .filter((t) => includeArchived || !t.archived)
      .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  }

  getThread(threadId) {
    if (!threadId) return null;
    const map = this._readThreadsMap();
    return Object.hasOwn(map,threadId) ? map[threadId] : null;
  }

  upsertThread(input = {}) {
    return locked(this.threadsFile,()=>this._upsertThread(...arguments));
  }
  _upsertThread(input = {}) {
    const map = this._readThreadsMap();
    const id = input.thread_id ? validId(safeId(input.thread_id)) : safeId('', 'task');
    const now = new Date().toISOString();
    const prev = map[id] || {
      thread_id: id,
      title: truncateText(input.title || '未命名协作任务', 100),
      workspace: input.workspace || '',
      mode: input.mode || 'default', // default | negotiated
      lead: input.lead || 'antigravity', // antigravity | codex
      status: input.status || 'active',
      codex_session_id: input.codex_session_id || '',
      antigravity_model: input.antigravity_model || '默认模型',
      codex_model: input.codex_model || '默认模型',
      codex_reasoning: input.codex_reasoning || '默认',
      negotiation_rounds: 0,
      rework_rounds: 0,
      pending_for_antigravity: null,
      live_run: null,
      archived: false,
      created_at: now,
      updated_at: now,
    };

    const next = {
      ...prev,
      ...(input.title ? { title: truncateText(input.title, 100) } : {}),
      ...(input.workspace !== undefined && input.workspace !== '' ? { workspace: input.workspace } : {}),
      ...(input.mode ? { mode: input.mode } : {}),
      ...(input.lead ? { lead: input.lead } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.codex_session_id !== undefined && input.codex_session_id !== ''
        ? { codex_session_id: input.codex_session_id }
        : {}),
      ...(input.antigravity_model ? { antigravity_model: input.antigravity_model } : {}),
      ...(input.codex_model ? { codex_model: input.codex_model } : {}),
      ...(input.codex_reasoning ? { codex_reasoning: input.codex_reasoning } : {}),
      ...(typeof input.negotiation_rounds === 'number' ? { negotiation_rounds: input.negotiation_rounds } : {}),
      ...(typeof input.rework_rounds === 'number' ? { rework_rounds: input.rework_rounds } : {}),
      ...(input.pending_for_antigravity !== undefined
        ? { pending_for_antigravity: input.pending_for_antigravity }
        : {}),
      ...(input.live_run !== undefined ? { live_run: input.live_run } : {}),
      ...(typeof input.archived === 'boolean' ? { archived: input.archived } : {}),
      updated_at: now,
    };

    if(next.participants && input.codex_session_id) {
      const primary=next.participants.find(p=>p.connection_id==='codex');
      if(primary && primary.session_id!==input.codex_session_id) Object.assign(primary,{session_id:input.codex_session_id,driver:'cli'});
    }
    map[id] = next;
    this._writeThreadsMap(map);
    return next;
  }

  // 更新任务链实时执行进度（用于前端 2s 轮询展示当前步骤，零模型消耗）
  updateLiveRun(threadId, patch = {}) {
    return locked(this.threadsFile,()=>this._updateLiveRun(...arguments));
  }
  _updateLiveRun(threadId, patch = {}) {
    const t = this.getThread(threadId);
    if (!t) return null;
    const now = new Date().toISOString();
    const prev = t.live_run && typeof t.live_run === 'object' ? t.live_run : {};
    const prevSteps = Array.isArray(prev.steps) ? prev.steps : [];
    const nextSteps = patch.step
      ? [
          ...prevSteps,
          {
            at: now,
            phase: truncateText(patch.step.phase || '', 40),
            detail: truncateText(patch.step.detail || '', 160),
            itemType: String(patch.step.itemType || 'info'),
          },
        ].slice(-12)
      : prevSteps;

    const liveRun = {
      active: patch.active !== undefined ? Boolean(patch.active) : Boolean(prev.active),
      task_title: truncateText(patch.task_title ?? prev.task_title ?? t.title, 100),
      phase: truncateText(patch.phase ?? prev.phase ?? '', 60),
      detail: truncateText(patch.detail ?? prev.detail ?? '', 180),
      session_id: patch.session_id ?? prev.session_id ?? t.codex_session_id ?? '',
      desktop_uri: patch.desktop_uri ?? prev.desktop_uri ?? '',
      started_at: patch.started_at ?? prev.started_at ?? now,
      updated_at: now,
      steps: nextSteps,
    };

    return this.upsertThread({
      thread_id: threadId,
      ...(patch.session_id ? { codex_session_id: patch.session_id } : {}),
      live_run: liveRun,
    });
  }

  getContext(threadId) {
    const id = safeId(threadId);
    const filePath = path.join(this.contextsDir, `${id}.json`);
    try {
      if (!fs.existsSync(filePath)) {
        return {
          thread_id: id,
          goal: '',
          decisions: [],
          contracts: [],
          modified_files: [],
          known_pitfalls: [],
          todos: [],
          updated_at: null,
        };
      }
      return read(filePath,{});
    } catch {
      return {
        thread_id: id,
        goal: '',
        decisions: [],
        contracts: [],
        modified_files: [],
        known_pitfalls: [],
        todos: [],
        updated_at: null,
      };
    }
  }

  updateContext(threadId, patch = {}, { replace = false } = {}) {
    return locked(this.threadsFile,()=>this._updateContext(...arguments));
  }
  _updateContext(threadId, patch = {}, { replace = false, expected } = {}) {
    const id = safeId(threadId);
    const prev = this.getContext(id);
    if(expected)for(const key of Object.keys(patch)){
      check(Object.hasOwn(expected,key) && (JSON.stringify(prev[key]??(key==='goal'?'':[]))===JSON.stringify(expected[key])
       ||JSON.stringify(prev[key])===JSON.stringify(patch[key])),'另一端修改了同一字段。已保留你的输入，请先复制草稿，再重新打开状态卡核对。',409);
    }
    const next = {
      thread_id: id,
      goal: patch.goal !== undefined ? truncateText(patch.goal, MAX_GOAL_LEN) : prev.goal,
      decisions: patch.decisions !== undefined ? normalizeList(patch.decisions, prev.decisions, replace) : prev.decisions,
      contracts: patch.contracts !== undefined ? normalizeList(patch.contracts, prev.contracts, replace) : prev.contracts,
      modified_files:
        patch.modified_files !== undefined
          ? normalizeList(patch.modified_files, prev.modified_files, replace)
          : prev.modified_files,
      known_pitfalls:
        patch.known_pitfalls !== undefined
          ? normalizeList(patch.known_pitfalls, prev.known_pitfalls, replace)
          : prev.known_pitfalls,
      todos: patch.todos !== undefined ? normalizeList(patch.todos, prev.todos, replace) : prev.todos,
      updated_at: new Date().toISOString(),
    };
    atomicWriteJson(path.join(this.contextsDir, `${id}.json`), next);
    if (this.getThread(id)) {
      this.upsertThread({ thread_id: id });
    }
    return next;
  }

  appendMessage(threadId, msg = {}) {
    const id = safeId(threadId);
    const filePath = path.join(this.messagesDir, `${id}.jsonl`);
    ensureDir(path.dirname(filePath));
    const record = {
      id: `m-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
      thread_id: id,
      timestamp: new Date().toISOString(),
      sender: msg.sender || 'system', // antigravity | codex | user | system
      role: msg.role || 'worker', // lead | worker | reviewer | user | system
      kind: msg.kind || 'note', // plan | negotiate | dispatch | summary | review | rework | accept | blocked | note
      model: msg.model || '',
      reasoning_effort: msg.reasoning_effort || '',
      duration_ms: typeof msg.duration_ms === 'number' ? msg.duration_ms : null,
      session_id: msg.session_id || '',
      title: truncateText(msg.title || '', 120),
      summary: truncateText(msg.summary || '', 500000),
      participant_id: msg.participant_id || '',
      display_name: msg.display_name || '',
      run_id: msg.run_id || '',
      task_id: msg.task_id || '',
      attachments: msg.attachments || [],
      ...(Array.isArray(msg.quotes) && msg.quotes.length ? { quotes: msg.quotes.slice(0, 6) } : {}),
      files: Array.isArray(msg.files) ? msg.files.slice(0, 30).map((f) => String(f)) : [],
      verification: truncateText(msg.verification || '', 800),
      next_step: truncateText(msg.next_step || '', 400),
      status: msg.status || 'ok', // ok | running | pending | warning | error
    };
    fs.appendFileSync(filePath, `${JSON.stringify(record)}\n`, 'utf8');
    if (this.getThread(id)) {
      this.upsertThread({ thread_id: id });
    }
    return record;
  }

  getMessages(threadId, {limit=100,includeMemo=true}={}) {
    const file = path.join(this.messagesDir,safeId(threadId)+'.jsonl');
    if (includeMemo) return lines(file,limit);
    return lines(file,0).filter((m) => m && m.kind !== 'memo').slice(-limit);
  }

  _readWatchesMap() {
    return read(this.watchesFile, {});
  }

  _writeWatchesMap(map) {
    atomicWriteJson(this.watchesFile, map);
  }

  listWatches({ onlyActive = false } = {}) {
    const map = this._readWatchesMap();
    return Object.values(map)
      .filter((w) => !onlyActive || w.status === 'watching')
      .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  }

  getWatch(watchId) {
    if (!watchId) return null;
    const map = this._readWatchesMap();
    return map[watchId] || null;
  }

  upsertWatch(input = {}) {
    return locked(this.threadsFile,()=>this._upsertWatch(...arguments));
  }
  _upsertWatch(input = {}) {
    const map = this._readWatchesMap();
    const id = input.watch_id ? safeId(input.watch_id, 'w') : safeId('', 'watch');
    const now = new Date().toISOString();
    const prev = map[id] || {
      watch_id: id,
      codex_session_id: input.codex_session_id || '',
      codex_title: truncateText(input.codex_title || 'Codex 任务', 100),
      rollout_path: input.rollout_path || '',
      cwd: input.cwd || '',
      thread_id: input.thread_id || '',
      baseline_turn_id: input.baseline_turn_id || '',
      trigger_if_already_completed: Boolean(input.trigger_if_already_completed),
      followup_prompt: truncateText(input.followup_prompt || '', 1500),
      antigravity_model: input.antigravity_model || '',
      mode: input.mode || 'handoff', // handoff（完成后唤醒 Antigravity） | sync_only（同步桌面补充对话结果到协作室）
      status: input.status || 'watching', // watching | triggered | cancelled
      last_codex_state: input.last_codex_state || 'unknown',
      last_error: '',
      last_checked_at: now,
      triggered_at: '',
      triggered_turn_id: '',
      trigger_result: '',
      created_at: now,
      updated_at: now,
    };

    const next = {
      ...prev,
      ...(input.codex_session_id ? { codex_session_id: input.codex_session_id } : {}),
      ...(input.codex_title ? { codex_title: truncateText(input.codex_title, 100) } : {}),
      ...(input.rollout_path ? { rollout_path: input.rollout_path } : {}),
      ...(input.cwd !== undefined && input.cwd !== '' ? { cwd: input.cwd } : {}),
      ...(input.thread_id ? { thread_id: input.thread_id } : {}),
      ...(input.baseline_turn_id !== undefined ? { baseline_turn_id: input.baseline_turn_id } : {}),
      ...(typeof input.trigger_if_already_completed === 'boolean'
        ? { trigger_if_already_completed: input.trigger_if_already_completed }
        : {}),
      ...(input.followup_prompt ? { followup_prompt: truncateText(input.followup_prompt, 1500) } : {}),
      ...(input.antigravity_model !== undefined ? { antigravity_model: input.antigravity_model } : {}),
      ...(input.mode ? { mode: input.mode } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.last_codex_state ? { last_codex_state: input.last_codex_state } : {}),
      ...(input.last_error !== undefined ? { last_error: truncateText(input.last_error, 400) } : {}),
      ...(input.last_checked_at ? { last_checked_at: input.last_checked_at } : {}),
      ...(input.triggered_at ? { triggered_at: input.triggered_at } : {}),
      ...(input.triggered_turn_id ? { triggered_turn_id: input.triggered_turn_id } : {}),
      ...(input.trigger_result !== undefined ? { trigger_result: truncateText(input.trigger_result, 400) } : {}),
      updated_at: now,
    };

    map[id] = next;
    this._writeWatchesMap(map);
    return next;
  }

  getDashboardSnapshot(selectedThreadId = '', { includeArchived = false } = {}) {
    const threads = this.listThreads({ includeArchived });
    let activeThread = null;
    if (selectedThreadId) {
      activeThread = threads.find((t) => t.thread_id === selectedThreadId) || this.getThread(selectedThreadId);
    }
    if (!activeThread && threads.length > 0) {
      activeThread = threads[0];
    }
    const messages = activeThread ? this.getMessages(activeThread.thread_id, { limit: 150 }) : [];
    const context = activeThread ? this.getContext(activeThread.thread_id) : null;
    const runtime = this.readAntigravityRuntime();
    const watches = this.listWatches();

    return {
      generated_at: new Date().toISOString(),
      antigravity_bridge_ready: Boolean(runtime?.ls_address && runtime?.csrf_token),
      threads,
      active_thread_id: activeThread ? activeThread.thread_id : '',
      active_thread: activeThread,
      context,
      messages,
      watches,
    };
  }

  // 面向模型工具的最小化安全投影：排除个人备忘、rollout 路径与非公开内部字段
  getModelSafeSnapshot(selectedThreadId = '', { includeArchived = false } = {}) {
    const threads = this.listThreads({ includeArchived }).map((t) => ({
      thread_id: t.thread_id,
      title: t.title,
      workspace: t.workspace,
      unassigned: Boolean(t.unassigned),
      lead: t.lead,
      status: t.status,
      updated_at: t.updated_at,
    }));
    let active = null;
    if (selectedThreadId) {
      active = threads.find((t) => t.thread_id === selectedThreadId) || null;
      if (!active) {
        const raw = this.getThread(selectedThreadId);
        if (raw) {
          active = {
            thread_id: raw.thread_id,
            title: raw.title,
            workspace: raw.workspace,
            unassigned: Boolean(raw.unassigned),
            lead: raw.lead,
            status: raw.status,
            updated_at: raw.updated_at,
          };
        }
      }
    }
    if (!active && threads.length > 0) active = threads[0];
    const messages = active
      ? this.getMessages(active.thread_id, { limit: 20, includeMemo: false }).map((m) => ({
          id: m.id,
          timestamp: m.timestamp,
          sender: m.sender,
          role: m.role,
          kind: m.kind,
          title: m.title,
          summary: truncateText(m.summary, 600),
          status: m.status,
        }))
      : [];
    const context = active ? this.getContext(active.thread_id) : null;
    return {
      generated_at: new Date().toISOString(),
      active_thread_id: active ? active.thread_id : '',
      active_thread: active,
      thread_count: threads.length,
      threads: threads.slice(0, 20),
      context,
      messages,
    };
  }
}
