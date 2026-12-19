import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';

// 复用现有 agent-collab 插件的 Codex 执行、重命名与桌面拉起核心能力，避免逻辑重复
import * as runners from '../../../plugin/server/runners.mjs';

export const {
  findCodexBinary,
  runCodexTask,
  runCodexReview,
  openCodexDesktopThread,
  renameCodexThread,
  queueCodexFollowup,
  codexThreadUri,
  isValidUuid,
  extractGitChangedFiles,
} = runners;

const ANTIGRAVITY_EXE = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'Programs',
  'antigravity',
  'Antigravity.exe',
);

const CODEX_APP_USER_MODEL_ID = 'OpenAI.Codex_2p2nqsd0c76g0!App';

let cachedRateLimits = { at: 0, data: null };
let rateLimitsInflight = null;
let cachedProcSnapshot = { at: 0, text: '' };
let cachedProbeEngines = { at: 0, data: null };

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getProcessSnapshotText() {
  if (process.platform !== 'win32') return '';
  const now = Date.now();
  if (now - cachedProcSnapshot.at < 12000 && cachedProcSnapshot.text) {
    return cachedProcSnapshot.text;
  }
  return new Promise((resolve) => {
    execFile(
      'tasklist',
      ['/FO', 'CSV', '/NH'],
      { encoding: 'utf8', windowsHide: true, timeout: 3000, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        const text = !err && stdout ? stdout.toLowerCase() : '';
        if (text) cachedProcSnapshot = { at: Date.now(), text };
        resolve(text);
      },
    );
  });
}

async function isProcessRunning(imageNames = []) {
  const lower = await getProcessSnapshotText();
  if (!lower) return false;
  return imageNames.some((name) => lower.includes(`"${name.toLowerCase()}"`));
}

async function callAntigravityService(runtime, service, method, body = {}, timeoutMs = 4000) {
  if (!runtime?.ls_address || !runtime?.csrf_token) {
    return { ok: false, status: 0, error: 'Antigravity 运行期连接信息未就绪', data: null };
  }
  try {
    const resp = await fetch(`http://${runtime.ls_address}/${service}/${method}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': runtime.csrf_token,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await resp.text().catch(() => '');
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = null;
    }
    if (!resp.ok) {
      return { ok: false, status: resp.status, error: text.slice(0, 200) || `HTTP ${resp.status}`, data };
    }
    return { ok: true, status: resp.status, error: '', data };
  } catch (err) {
    return { ok: false, status: 0, error: err.message, data: null };
  }
}

/**
 * 纯只读零额度探活 Antigravity 与 Codex 双引擎当前运行状态（全异步 + 12 秒缓存不卡事件循环）。
 */
export async function probeEngines(store, { force = false } = {}) {
  const now = Date.now();
  if (!force && cachedProbeEngines.data && now - cachedProbeEngines.at < 12000) {
    return cachedProbeEngines.data;
  }

  const runtime = store.readAntigravityRuntime();
  const [agProc, codexDesktop, ping] = await Promise.all([
    isProcessRunning(['Antigravity.exe', 'language_server.exe']),
    isProcessRunning(['ChatGPT.exe']),
    runtime?.ls_address && runtime?.csrf_token
      ? callAntigravityService(runtime, 'product.v1.ConversationService', 'ListConversations', { pageSize: 1 }, 1800)
      : Promise.resolve({ ok: false }),
  ]);

  const codexBin = findCodexBinary();
  const result = {
    antigravity: {
      online: Boolean(ping?.ok),
      process_running: agProc,
      executable_exists: fs.existsSync(ANTIGRAVITY_EXE),
      ls_address: runtime?.ls_address || '',
    },
    codex: {
      cli_ready: codexBin.found,
      desktop_running: codexDesktop,
      via: codexBin.via,
    },
  };
  cachedProbeEngines = { at: Date.now(), data: result };
  return result;
}

/**
 * 若 Antigravity 未启动或桥未通，尝试拉起主程序并等待本地服务就绪。
 */
export async function ensureAntigravityRunning(store, { timeoutMs = 20000, dryRun = false } = {}) {
  if (dryRun) {
    return { ready: true, launched: false, dryRun: true, note: '[Dry-Run] 跳过实际拉起 Antigravity' };
  }
  const initial = await probeEngines(store, { force: true });
  if (initial.antigravity.online) {
    return { ready: true, launched: false, note: 'Antigravity 在线' };
  }
  if (!fs.existsSync(ANTIGRAVITY_EXE)) {
    return { ready: false, launched: false, note: `未找到 Antigravity 可执行文件：${ANTIGRAVITY_EXE}` };
  }
  if (!initial.antigravity.process_running) {
    try {
      const child = spawn(ANTIGRAVITY_EXE, [], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
    } catch (err) {
      return { ready: false, launched: false, note: `拉起 Antigravity 失败：${err.message}` };
    }
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(1500);
    const check = await probeEngines(store, { force: true });
    if (check.antigravity.online) {
      return { ready: true, launched: true, note: '已自动唤起 Antigravity 并连通本地桥' };
    }
  }
  return {
    ready: false,
    launched: true,
    note: '已尝试启动 Antigravity，但尚未在超时内检测到可用本地服务（请确认 Antigravity 已就绪并开启 agent-collab 插件）',
  };
}

/**
 * 若 Codex 桌面端未启动，自动唤起桌面端应用；CLI 执行只要 binary 存在即可直接推进。
 */
export async function ensureCodexRunning(store, { openDesktop = true, timeoutMs = 10000, dryRun = false } = {}) {
  const bin = findCodexBinary();
  if (dryRun) {
    return { ready: true, desktop_running: true, launched: false, dryRun: true, note: '[Dry-Run] Codex 就绪' };
  }
  if (!bin.found) {
    return { ready: false, desktop_running: false, launched: false, note: '未在本机找到 codex 可执行文件' };
  }
  if (!openDesktop || process.platform !== 'win32') {
    return { ready: true, desktop_running: await isProcessRunning(['ChatGPT.exe']), launched: false, note: 'Codex CLI 就绪' };
  }
  if (await isProcessRunning(['ChatGPT.exe'])) {
    return { ready: true, desktop_running: true, launched: false, note: 'Codex 桌面端已在运行' };
  }

  try {
    const explorer = path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe');
    const child = spawn(explorer, [`shell:AppsFolder\\${CODEX_APP_USER_MODEL_ID}`], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch {
    // 兜底不阻塞 CLI 跑任务
    return { ready: true, desktop_running: false, launched: false, note: '拉起桌面端失败，使用 CLI 继续执行' };
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(1200);
    cachedProcSnapshot.at = 0;
    if (await isProcessRunning(['ChatGPT.exe'])) {
      return { ready: true, desktop_running: true, launched: true, note: '已自动唤起 Codex 桌面端' };
    }
  }
  return { ready: true, desktop_running: false, launched: true, note: '已触发 Codex 桌面端启动，CLI 先行执行任务' };
}

/**
 * 如实把用户选择的 Antigravity 模型标签映射为 ConversationService 可接受的参数。
 * 注：公开接口仅文档化 model/tier，没有独立推理强度字段；文档已对用户透明展示该边界。
 */
export function mapAntigravityModel(modelLabel = '') {
  const raw = String(modelLabel || '').trim();
  const id=raw.split(/\s+·\s+/)[0];
  return { apiModel: id && id!=='默认模型' ? id : '', note: '桌面接口无法核实执行模型或独立调整推理强度' };
}

function extractAntigravityTranscriptReply(conversationId) {
  if (!conversationId) return '';
  const transcriptPath = path.join(
    os.homedir(),
    '.gemini',
    'antigravity',
    'brain',
    conversationId,
    '.system_generated',
    'logs',
    'transcript.jsonl',
  );
  if (!fs.existsSync(transcriptPath)) return '';
  try {
    const lines = fs.readFileSync(transcriptPath, 'utf8').split(/\r?\n/).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      try {
        const entry = JSON.parse(lines[i]);
        const role = entry.role || entry.author || entry.message?.role || '';
        if (String(role).toLowerCase() === 'assistant' || String(role).toLowerCase() === 'model') {
          const text =
            entry.text ||
            entry.content ||
            (Array.isArray(entry.parts) ? entry.parts.map((p) => p.text || '').join('\n') : '') ||
            (Array.isArray(entry.message?.content)
              ? entry.message.content.map((p) => p.text || '').join('\n')
              : '');
          if (String(text).trim()) return String(text).trim().slice(0, 300000);
        }
      } catch {
        // 忽略单行解析异常
      }
    }
  } catch {
    // 忽略读取异常
  }
  return '';
}

/**
 * 调用 Antigravity 本地 ConversationService 执行一次对话任务并轮询至完成。
 */
export async function runAntigravityTurn({
  store,
  title,
  prompt,
  signal, onSession,
  modelLabel = '',
  timeoutMs = 10 * 60 * 1000,
  onProgress = null,
  dryRun = false,
}) {
  const mapped = mapAntigravityModel(modelLabel);
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      conversationId: `dry-ag-${Date.now().toString(36)}`,
      mappedModel: mapped.apiModel,
      summary: `[Dry-Run] Antigravity 已完成任务「${title}」（请求模型 ${modelLabel || '默认'} -> ${mapped.apiModel}）。`,
      durationMs: 0,
      error: '',
    };
  }

  signal?.throwIfAborted();
  const readyRes = await ensureAntigravityRunning(store, { timeoutMs: 20000 });
  if (!readyRes.ready) {
    return {
      ok: false,
      dryRun: false,
      conversationId: '',
      mappedModel: mapped.apiModel,
      summary: '',
      durationMs: 0,
      error: readyRes.note,
    };
  }

  const runtime = store.readAntigravityRuntime();
  const start = Date.now();
  const body = {
    title: title || '榫合 Tenmor 子任务',
    tags: ['agent-collab-studio'],
    ...(mapped.apiModel ? {model:mapped.apiModel} : {}),
    prompt: [{ text: prompt }],
  };
  if (runtime?.project_id) body.projectId = runtime.project_id;

  const created = await callAntigravityService(
    runtime,
    'product.v1.ConversationService',
    'CreateConversation',
    body,
    10000,
  );
  if (!created.ok) {
    return {
      ok: false,
      dryRun: false,
      conversationId: '',
      mappedModel: mapped.apiModel,
      summary: '',
      durationMs: Date.now() - start,
      error: `创建 Antigravity 对话失败：${created.error}`,
    };
  }

  const convId = created.data?.conversation?.id || '';
  if (!convId) throw new Error('Antigravity 未返回会话标识，执行结果未知');

  if (typeof onProgress === 'function') {
    onProgress({ phase: 'Antigravity 执行中', detail: `对话 ${convId.slice(0, 8)} (${mapped.apiModel})` });
  }

  onSession?.(convId);
  const deadline = Date.now() + timeoutMs;
  let lastState = null;
  while (Date.now() < deadline) {
    signal?.throwIfAborted();
    await sleep(2500);
    const poll = await callAntigravityService(
      runtime,
      'product.v1.ConversationService',
      'GetConversation',
      { conversationId: convId },
      5000,
    );
    if (!poll.ok) continue;
    const conv = poll.data?.conversation || poll.data;
    const runState = conv?.state?.runState || '';
    lastState = conv?.state || null;
    if (runState && !['RUN_STATE_RUNNING','RUN_STATE_CANCELLING'].includes(runState)) {
      break;
    }
    if (typeof onProgress === 'function') {
      onProgress({
        phase: 'Antigravity 运行中',
        detail: conv?.state?.summary || `对话 ${convId.slice(0, 8)} 正在处理`,
      });
    }
  }

  if(!['RUN_STATE_IDLE','IDLE'].includes(lastState?.runState)) throw new Error('旧版桌面接口未确认完成，请检查原会话');
  const summary=extractAntigravityTranscriptReply(convId)||lastState?.summary;
  if(!summary) throw new Error('Antigravity 没有返回可用回复，请在原会话检查结果');
  return {ok:true,conversationId:convId,summary,mappedModel:mapped.apiModel,durationMs:Date.now()-start};
}

/**
 * 立即同步返回当前缓存的 Codex 用量；若尚无缓存或已过期，在后台异步刷新并通过回调广播给前端，绝不阻塞首屏。
 */
export function getCachedCodexRateLimits(onReady = null) {
  const now = Date.now();
  const stale = !cachedRateLimits.data || now - cachedRateLimits.at > 60000;
  if (stale && !rateLimitsInflight) {
    rateLimitsInflight = readCodexRateLimits({ force: true })
      .then((res) => {
        if (typeof onReady === 'function') onReady(res);
        return res;
      })
      .catch(() => null)
      .finally(() => {
        rateLimitsInflight = null;
      });
  }
  return (
    cachedRateLimits.data || {
      available: false,
      loading: true,
      reason: '正在后台读取 Codex 实时配额…',
      windows: [],
      fetched_at: '',
    }
  );
}

/**
 * 零额度调用官方 codex app-server 的 account/rateLimits/read 读取 5 小时与周限额真实用量。
 */
export async function readCodexRateLimits({ force = false, timeoutMs = 5500 } = {}) {
  const now = Date.now();
  if (!force && cachedRateLimits.data && now - cachedRateLimits.at < 60000) {
    return cachedRateLimits.data;
  }

  const bin = findCodexBinary();
  if (!bin.found) {
    return { available: false, reason: '未检测到 Codex CLI', windows: [], fetched_at: new Date().toISOString() };
  }

  const result = await new Promise((resolve) => {
    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // 忽略
      }
      resolve(payload);
    };

    const spawnArgs = [...(bin.prefixArgs || []), 'app-server'];
    const isCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin.command);
    const child = spawn(bin.command, spawnArgs, {
      shell: isCmd,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: process.env,
    });

    const timer = setTimeout(() => {
      finish({ available: false, reason: '读取 Codex 用量超时', windows: [], fetched_at: new Date().toISOString() });
    }, timeoutMs);

    let buf = '';
    child.stdout?.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const raw of lines) {
        const trimmed = raw.trim();
        if (!trimmed.startsWith('{')) continue;
        try {
          const msg = JSON.parse(trimmed);
          if (msg.id === 1 && !msg.error) {
            child.stdin?.write(
              `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'account/rateLimits/read', params: {} })}\n`,
            );
          } else if (msg.id === 2) {
            if (msg.error) {
              finish({
                available: false,
                reason: msg.error.message || '读取限额失败',
                windows: [],
                fetched_at: new Date().toISOString(),
              });
            } else {
              finish(parseCodexRateLimitResult(msg.result));
            }
          }
        } catch {
          // 忽略非 JSON
        }
      }
    });

    child.on('error', (err) =>
      finish({ available: false, reason: err.message, windows: [], fetched_at: new Date().toISOString() }),
    );
    child.on('close', () =>
      finish({ available: false, reason: 'app-server 提前退出', windows: [], fetched_at: new Date().toISOString() }),
    );
    child.stdin?.on('error', () => {});
    child.stdin?.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'agent-collab-studio', version: '1.0.0' } },
      })}\n`,
    );
  });

  cachedRateLimits = { at: Date.now(), data: result };
  return result;
}

function parseCodexRateLimitResult(res) {
  const buckets =
    res?.rateLimitsByLimitId && typeof res.rateLimitsByLimitId === 'object'
      ? res.rateLimitsByLimitId
      : res?.rateLimits
        ? { default: res.rateLimits }
        : {};
  const windows = [];
  for (const [bucketId, bucket] of Object.entries(buckets)) {
    if (!bucket || typeof bucket !== 'object') continue;
    for (const slot of ['primary', 'secondary']) {
      const w = bucket[slot];
      if (!w || typeof w !== 'object') continue;
      if (typeof w.usedPercent !== 'number') continue;
      const mins = typeof w.windowDurationMins === 'number' ? w.windowDurationMins : null;
      const label =
        mins === 300
          ? '5小时窗口'
          : mins === 10080
            ? '周窗口'
            : mins
              ? `${Math.round(mins / 60)}小时窗口`
              : slot === 'primary'
                ? '主窗口'
                : '周窗口';
      windows.push({
        bucket: bucketId,
        slot,
        label,
        used_percent: Math.round(w.usedPercent * 10) / 10,
        remaining_percent: Math.max(0, Math.round((100 - w.usedPercent) * 10) / 10),
        window_minutes: mins,
        resets_at: typeof w.resetsAt === 'number' ? new Date(w.resetsAt * 1000).toISOString() : null,
      });
    }
  }
  return {
    available: windows.length > 0,
    reason: windows.length > 0 ? '' : 'Codex 未返回限额窗口字段',
    windows,
    fetched_at: new Date().toISOString(),
  };
}
