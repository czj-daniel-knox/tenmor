import {usageOf} from '../../adapters/usage.mjs';
import {codexMcpDisableCliArgs,managedWorkerEnv} from '../../adapters/mcp-guard.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';

// 双向调度执行器：封装本机 Codex CLI 流式调用、桌面端会话联动与 Antigravity 本地唤醒

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(id) {
  return typeof id === 'string' && UUID_RE.test(id.trim());
}

export function codexThreadUri(sessionId) {
  return isValidUuid(sessionId) ? `codex://threads/${sessionId.trim()}` : '';
}

// 通过 Windows 原生协议在 Codex 桌面端打开并聚焦指定独立会话
export function openCodexDesktopThread(sessionId, { dryRun = false } = {}) {
  const uri = codexThreadUri(sessionId);
  if (!uri) {
    return { opened: false, uri: '', error: '无效的 Codex 会话 UUID' };
  }
  if (dryRun) {
    return { opened: false, dryRun: true, uri, error: '' };
  }
  if (process.platform !== 'win32') {
    return { opened: false, uri, error: '当前仅支持 Windows 桌面端自动拉起' };
  }
  try {
    const explorer = path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe');
    const child = spawn(explorer, [uri], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return { opened: true, uri, error: '' };
  } catch (err) {
    return { opened: false, uri, error: err.message };
  }
}

// 通过官方 codex app-server 的 thread/name/set 将会话侧边栏标题设为实际任务名（零模型额度消耗）
export function renameCodexThread(sessionId, name, { timeoutMs = 4000, dryRun = false } = {}) {
  const cleanName = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 96);
  if (!isValidUuid(sessionId) || !cleanName) {
    return Promise.resolve({ ok: false, renamed: false, error: '无效的 sessionId 或标题' });
  }
  if (dryRun) {
    return Promise.resolve({ ok: true, renamed: true, dryRun: true, name: cleanName, error: '' });
  }

  const bin = findCodexBinary();
  if (!bin.found) {
    return Promise.resolve({ ok: false, renamed: false, error: '未找到 codex 二进制' });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // 忽略
      }
      resolve(res);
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
      finish({ ok: false, renamed: false, error: 'app-server 重命名超时' });
    }, timeoutMs);

    let lineBuf = '';
    child.stdout?.on('data', (chunk) => {
      lineBuf += chunk.toString('utf8');
      const parts = lineBuf.split(/\r?\n/);
      lineBuf = parts.pop() || '';
      for (const raw of parts) {
        const trimmed = raw.trim();
        if (!trimmed.startsWith('{')) continue;
        try {
          const msg = JSON.parse(trimmed);
          if (msg.id === 1 && !msg.error) {
            child.stdin?.write(
              `${JSON.stringify({
                jsonrpc: '2.0',
                id: 2,
                method: 'thread/name/set',
                params: { threadId: sessionId.trim(), name: cleanName },
              })}\n`,
            );
          } else if (msg.id === 2) {
            if (msg.error) {
              finish({ ok: false, renamed: false, error: msg.error.message || JSON.stringify(msg.error) });
            } else {
              finish({ ok: true, renamed: true, name: cleanName, error: '' });
            }
          }
        } catch {
          // 忽略非 JSON 行
        }
      }
    });

    child.on('error', (err) => finish({ ok: false, renamed: false, error: err.message }));
    child.on('close', () => finish({ ok: false, renamed: false, error: 'app-server 提前退出' }));
    child.stdin?.on('error', () => {});
    child.stdin?.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'agent-collab', version: '1.1.0' } },
      })}\n`,
    );
  });
}

// 通过官方 codex queue 向已有桌面端会话安全排队投递用户补充要求（不与运行中进程抢锁）
export async function queueCodexFollowup({ sessionId, message, cwd = '', dryRun = false }) {
  if (!isValidUuid(sessionId)) {
    return { ok: false, error: '无效的 Codex 会话 ID' };
  }
  const cleanMsg = String(message || '').trim();
  if (!cleanMsg) {
    return { ok: false, error: '补充要求不能为空' };
  }
  const bin = findCodexBinary();
  const args = ['queue', '--thread', sessionId.trim(), '--message', cleanMsg, '--resume'];
  if (cwd) args.push('-C', cwd);
  const spawnArgs = [...(bin.prefixArgs || []), ...args];

  if (dryRun) {
    return { ok: true, dryRun: true, args: spawnArgs, output: '[Dry-Run] 已校验 codex queue 命令参数。', error: '' };
  }
  if (!bin.found) {
    return { ok: false, error: '未在本机找到 codex 可执行文件。' };
  }

  const res = await spawnCommand(bin.command, spawnArgs, {
    cwd: cwd || undefined,
    timeoutMs: 20000,
  });
  const ok = res.exitCode === 0 && !res.timedOut;
  return {
    ok,
    args: spawnArgs,
    output: (res.stdout || '').trim().slice(0, 600),
    error: ok ? '' : (res.stderr || res.stdout || `退出码 ${res.exitCode}`).trim().slice(0, 400),
  };
}

function resolveNpmCodexScript(cmdPath) {
  if (process.platform !== 'win32' || !/\.cmd$/i.test(cmdPath)) return '';
  try {
    const dir = path.dirname(cmdPath);
    const directJs = path.join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (fs.existsSync(directJs)) return directJs;
    const raw = fs.readFileSync(cmdPath, 'utf8');
    const m = raw.match(/%dp0%\\([^"'\r\n]+\.js)/i);
    if (m) {
      const parsedJs = path.join(dir, m[1]);
      if (fs.existsSync(parsedJs)) return parsedJs;
    }
  } catch {
    // 忽略解析异常，回退原始命令
  }
  return '';
}

let cachedCodexBin = { at: 0, value: null };
export function clearCodexBinaryCache() {
  cachedCodexBin = { at: 0, value: null };
}

export function findCodexBinary({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedCodexBin.value && now - cachedCodexBin.at < 30000) {
    return cachedCodexBin.value;
  }
  const cache = (val) => {
    cachedCodexBin = { at: Date.now(), value: val };
    return val;
  };
  // 1. 优先查 PATH 中的 codex（Windows 下优先 .exe，若是 npm .cmd 则直接解析底层 codex.js 规避 cmd.exe 拆参数）
  const probe = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['codex'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (probe.status === 0 && probe.stdout) {
    const candidates = probe.stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const exeFirst = candidates.find((p) => p.toLowerCase().endsWith('.exe'));
    const cmdFirst = candidates.find((p) => p.toLowerCase().endsWith('.cmd'));
    const picked = exeFirst || cmdFirst || candidates[0];
    if (picked) {
      const npmJs = resolveNpmCodexScript(picked);
      if (npmJs) {
        return cache({ found: true, command: process.execPath, prefixArgs: [npmJs], via: 'NpmNodeScript' });
      }
      return cache({ found: true, command: picked, prefixArgs: [], via: 'PATH' });
    }
  }

  // 2. 兜底查 Windows Codex 桌面应用自带引擎目录
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const binRoot = path.join(localAppData, 'OpenAI', 'Codex', 'bin');
  try {
    if (fs.existsSync(binRoot)) {
      const subdirs = fs
        .readdirSync(binRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => path.join(binRoot, d.name, 'codex.exe'))
        .filter((p) => fs.existsSync(p));
      if (subdirs.length > 0) {
        return cache({ found: true, command: subdirs[0], prefixArgs: [], via: 'CodexDesktopBin' });
      }
    }
  } catch {
    // 忽略目录访问异常
  }

  return cache({ found: false, command: 'codex', prefixArgs: [], via: 'missing' });
}

export function buildCodexExecArgs({
  prompt,
  cwd,
  sessionId = '',
  model = '',
  reasoningEffort = '',
  sandbox = 'workspace-write',
  approveForMe = false,
  useWorktree = false,
  ephemeral = false,
  skipGitRepoCheck = false,
  outputFile = '',
  useStdin = true,
  threadSource = 'vscode',
  disableCollabMcp = true,
  codexHome = '',
}) {
  const args = ['exec'];
  const isResume = Boolean(sessionId && sessionId.trim());
  const promptArg = useStdin ? '-' : prompt;
  const mcpArgs = disableCollabMcp ? codexMcpDisableCliArgs(codexHome) : [];

  if (isResume) {
    args.push('resume','-c','sandbox_mode="'+(sandbox==='read-only'?'read-only':'workspace-write')+'"');
    if (mcpArgs.length) args.push(...mcpArgs);
    if (model) args.push('-m', model);
    if (reasoningEffort) args.push('-c', `model_reasoning_effort=${reasoningEffort}`);
    if (useWorktree) args.push('--worktree');
    if (ephemeral) args.push('--ephemeral');
    if (skipGitRepoCheck) args.push('--skip-git-repo-check');
    args.push('--json');
    if (outputFile) args.push('-o', outputFile);
    args.push(sessionId.trim(), promptArg);
    return args;
  }

  if (cwd) args.push('-C', cwd);
  if (mcpArgs.length) args.push(...mcpArgs);
  if (model) args.push('-m', model);
  if (reasoningEffort) args.push('-c', `model_reasoning_effort=${reasoningEffort}`);
  // 严格最小权限：仅允许 read-only 或 workspace-write，绝不启用 danger-full-access 或 bypass
  const safeSandbox = sandbox === 'read-only' ? 'read-only' : 'workspace-write';
  args.push('-s', safeSandbox);
  if (approveForMe && safeSandbox === 'workspace-write') args.push('--approve-for-me');
  if (useWorktree) args.push('--worktree');
  if (ephemeral) args.push('--ephemeral');
  if (!ephemeral && threadSource) args.push('--thread-source', threadSource);
  if (skipGitRepoCheck) args.push('--skip-git-repo-check');
  args.push('--json');
  if (outputFile) args.push('-o', outputFile);
  args.push(promptArg);
  return args;
}

export function buildCodexReviewArgs({ prompt = '', model = '', reasoningEffort = '', disableCollabMcp = true, codexHome = '' }) {
  const args = ['review'];
  if (disableCollabMcp) args.push(...codexMcpDisableCliArgs(codexHome));
  if (model) args.push('-m', model);
  if (reasoningEffort) args.push('-c', `model_reasoning_effort=${reasoningEffort}`);
  if (prompt) args.push(prompt);
  return args;
}

export function extractGitChangedFiles(cwd) {
  if (!cwd || !fs.existsSync(cwd)) return { files: [], diffStat: '' };
  try {
    const st = spawnSync('git', ['status', '--short'], {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    });
    const df = spawnSync('git', ['diff', '--stat'], {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    });
    const files =
      st.status === 0 && st.stdout
        ? st.stdout
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l) => l.replace(/^[A-Z?]{1,2}\s+/, ''))
            .slice(0, 30)
        : [];
    const diffStat = df.status === 0 && df.stdout ? df.stdout.trim().slice(0, 600) : '';
    return { files, diffStat };
  } catch {
    return { files: [], diffStat: '' };
  }
}

function parseCodexJsonl(rawStdout) {
  let usage;
  let detectedSessionId = '';
  let lastAgentMessage = '';
  let errorHint = '';
  let rateLimited = false;

  for (const line of String(rawStdout || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const evt = JSON.parse(trimmed);
      if(evt.type==='turn.completed')usage=usageOf(evt.usage);
      const sid = evt.thread_id || evt.session_id || evt.thread?.id || evt.session?.id;
      if (sid && typeof sid === 'string') detectedSessionId = sid;
      if (evt.type === 'error' || evt.type === 'turn.failed' || evt.error) {
        const msg = evt.message || evt.error?.message || JSON.stringify(evt.error || evt);
        errorHint = String(msg).slice(0, 500);
        if (/usage_limit|rate.?limit|quota|429/i.test(errorHint)) rateLimited = true;
      }
      if (evt.item?.type === 'agent_message' && typeof evt.item.text === 'string') {
        lastAgentMessage = evt.item.text;
      } else if (typeof evt.last_agent_message === 'string') {
        lastAgentMessage = evt.last_agent_message;
      }
    } catch {
      // 忽略非 JSON 行
    }
  }
  return { detectedSessionId, lastAgentMessage, errorHint, rateLimited, usage };
}

// 将单条 Codex JSONL 事件转换为精简可读的实时进度描述
export function summarizeCodexJsonlEvent(evt) {
  if (!evt || typeof evt !== 'object') return null;
  const t = String(evt.type || '');
  if (t === 'thread.started') {
    return { phase: '已建立独立会话', detail: `会话 ID: ${evt.thread_id || ''}`, itemType: 'thread' };
  }
  if (t === 'turn.started') {
    return { phase: '开始分析与规划', detail: 'Codex 正在理解任务目标与工作区上下文', itemType: 'turn' };
  }
  if (t === 'item.started' || t === 'item.completed') {
    const item = evt.item || {};
    const it = String(item.type || '');
    const done = t === 'item.completed';
    if (it === 'command_execution') {
      const cmd = String(item.command || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      return {
        phase: done ? '命令执行完成' : '正在执行命令',
        detail: cmd || '运行本地检查/构建命令',
        itemType: 'command',
      };
    }
    if (it === 'file_change') {
      const paths = Array.isArray(item.changes)
        ? item.changes.map((c) => c.path || c.file).filter(Boolean).slice(0, 3)
        : [];
      return {
        phase: done ? '已更新文件' : '正在编辑文件',
        detail: paths.length ? paths.join(', ') : '修改工作区文件',
        itemType: 'file',
      };
    }
    if (it === 'mcp_tool_call') {
      const toolName = item.tool || item.name || 'MCP 工具';
      return {
        phase: done ? '工具调用完成' : '正在调用工具',
        detail: String(toolName).slice(0, 100),
        itemType: 'tool',
      };
    }
    if (it === 'reasoning') return null;
    if (it === 'agent_message' && done && typeof item.text === 'string' && item.text.trim()) {
      return {
        phase: '生成阶段输出',
        detail: item.text.replace(/\s+/g, ' ').trim().slice(0, 140),
        itemType: 'message',
      };
    }
  }
  if (t === 'turn.completed') {
    return { phase: '本轮执行完成', detail: '正在汇总结果与工作区变更', itemType: 'turn' };
  }
  if (t === 'turn.failed' || t === 'error') {
    const msg = evt.message || evt.error?.message || '执行遇到异常';
    return { phase: '执行受阻', detail: String(msg).slice(0, 140), itemType: 'error' };
  }
  return null;
}

function spawnCommand(command, args, { cwd, signal, timeoutMs = 15 * 60 * 1000, stdinText = null, onStdoutLine = null }) {
  return new Promise((resolve) => {
    const start = Date.now();
    const isCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(command);
    const child = spawn(command, args, {
      cwd: cwd || undefined,
      shell: isCmd,
      windowsHide: true,
      env: managedWorkerEnv(process.env),
    });

    if (stdinText !== null && stdinText !== undefined && child.stdin) {
      child.stdin.on('error', () => {
        // 忽略子进程提前退出时的 EPIPE
      });
      child.stdin.end(String(stdinText), 'utf8');
    }

    const abort=()=>{try { child.kill(); } catch {}};
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted) abort();
    child.once('close',()=>signal?.removeEventListener('abort',abort));
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    let stdout = '';
    let stderr = '';
    let lineBuffer = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // 忽略
      }
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      if (stdout.length < 2 * 1024 * 1024) stdout += text;
      if (typeof onStdoutLine === 'function') {
        lineBuffer += text;
        const lines = lineBuffer.split(/\r?\n/);
        lineBuffer = lines.pop() || '';
        for (const line of lines) {
          if (line.trim()) {
            try {
              onStdoutLine(line, Date.now() - start);
            } catch {
              // 回调异常不影响子进程执行
            }
          }
        }
      }
    });
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 512 * 1024) stderr += chunk.toString('utf8');
    });

    const flushResidual = () => {
      if (typeof onStdoutLine === 'function' && lineBuffer.trim()) {
        try {
          onStdoutLine(lineBuffer, Date.now() - start);
        } catch {
          // 忽略
        }
        lineBuffer = '';
      }
    };

    child.on('error', (err) => {
      clearTimeout(timer);
      flushResidual();
      resolve({
        exitCode: -1,
        stdout,
        stderr: `${stderr}\n${err.message}`.trim(),
        durationMs: Date.now() - start,
        timedOut,
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      flushResidual();
      resolve({
        exitCode: typeof code === 'number' ? code : -1,
        stdout,
        stderr,
        durationMs: Date.now() - start,
        timedOut,
      });
    });
  });
}

export async function runCodexTask(opts) {
  const bin = findCodexBinary();
  const tmpSummary = path.join(
    os.tmpdir(),
    `agent-collab-codex-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.md`,
  );

  const args = buildCodexExecArgs({ ...opts, outputFile: tmpSummary, useStdin: true });
  const spawnArgs = [...(bin.prefixArgs || []), ...args];

  if (opts.dryRun) {
    const fakeSession = opts.sessionId || '00000000-0000-0000-0000-000000000000';
    return {
      ok: true,
      dryRun: true,
      binary: bin,
      args: spawnArgs,
      sessionId: fakeSession,
      desktopOpened: false,
      desktopUri: codexThreadUri(fakeSession),
      renamed: Boolean(opts.taskTitle),
      summary: '[Dry-Run] 未实际调用 Codex，仅校验命令、会话标题与桌面联动参数。',
      files: [],
      diffStat: '',
      durationMs: 0,
      rateLimited: false,
      error: '',
    };
  }

  if (!bin.found) {
    return {
      ok: false,
      dryRun: false,
      binary: bin,
      args: spawnArgs,
      sessionId: opts.sessionId || '',
      desktopOpened: false,
      desktopUri: '',
      renamed: false,
      summary: '',
      files: [],
      diffStat: '',
      durationMs: 0,
      rateLimited: false,
      error: '未在本机找到 codex 可执行文件，请确认 Codex CLI 或桌面端已安装。',
    };
  }

  let liveSessionId = opts.sessionId || '';
  let desktopOpened = false;
  let desktopUri = codexThreadUri(liveSessionId);
  let renamed = false;
  let sessionHookFired = false;

  const triggerSessionReady = (sid) => {
    if (!isValidUuid(sid) || sessionHookFired) return;
    sessionHookFired = true;
    liveSessionId = sid.trim();
    desktopUri = codexThreadUri(liveSessionId);
    if (typeof opts.onSessionStarted === 'function') {
      try {
        opts.onSessionStarted(liveSessionId, desktopUri);
      } catch {
        // 忽略
      }
    }
    // 仅在用户明确选择时打开原会话。
    const shouldRename = Boolean(opts.taskTitle) && !opts.sessionId && !opts.ephemeral;
    const shouldOpen = opts.openInDesktop === true && !opts.ephemeral;
    Promise.resolve()
      .then(async () => {
        if (shouldRename) {
          const r = await renameCodexThread(liveSessionId, opts.taskTitle);
          renamed = Boolean(r.renamed);
        }
        if (shouldOpen) {
          const opened = openCodexDesktopThread(liveSessionId);
          desktopOpened = Boolean(opened.opened);
        }
      })
      .catch(() => {});
  };

  // 通知已绑定的原会话。
  if (isValidUuid(liveSessionId)) {
    triggerSessionReady(liveSessionId);
  }

  const res = await spawnCommand(bin.command, spawnArgs, {
    cwd: opts.cwd,
    timeoutMs: opts.timeoutMs || 15 * 60 * 1000,
    signal: opts.signal,
    stdinText: opts.prompt || '',
    onStdoutLine: (line, elapsedMs) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) return;
      try {
        const evt = JSON.parse(trimmed);
        const sid = evt.thread_id || evt.session_id || evt.thread?.id || evt.session?.id;
        if (sid && isValidUuid(sid)) {
          triggerSessionReady(sid);
        }
        const progress = summarizeCodexJsonlEvent(evt);
        if (progress && typeof opts.onProgress === 'function') {
          opts.onProgress({ ...progress, elapsedMs, sessionId: liveSessionId });
        }
      } catch {
        // 忽略非 JSON 行
      }
    },
  });

  const parsed = parseCodexJsonl(res.stdout);
  const finalSessionId = parsed.detectedSessionId || liveSessionId || opts.sessionId || '';
  if (isValidUuid(finalSessionId) && !sessionHookFired) {
    triggerSessionReady(finalSessionId);
  }

  let summary = '';
  try {
    if (fs.existsSync(tmpSummary)) {
      summary = fs.readFileSync(tmpSummary, 'utf8').trim();
      fs.unlinkSync(tmpSummary);
    }
  } catch {
    // 忽略清理异常
  }
  if (!summary) summary = parsed.lastAgentMessage || '';

  const rateLimited =
    parsed.rateLimited || /usage_limit|rate.?limit|quota|429/i.test(`${res.stderr}\n${parsed.errorHint}`);
  const git = extractGitChangedFiles(opts.cwd);
  const ok = res.exitCode === 0 && !res.timedOut && !rateLimited;
  const error = res.timedOut
    ? 'Codex 执行超时'
    : rateLimited
      ? `Codex 额度/限流触发：${parsed.errorHint || res.stderr.slice(0, 300)}`
      : res.exitCode !== 0
        ? parsed.errorHint || res.stderr.slice(0, 400) || `退出码 ${res.exitCode}`
        : '';

  return {
    ok,
    dryRun: false,
    binary: bin,
    args,
    sessionId: finalSessionId,
    desktopOpened,
    desktopUri: codexThreadUri(finalSessionId),
    renamed,
    summary,
    files: git.files,usage:parsed.usage,
    diffStat: git.diffStat,
    durationMs: res.durationMs,
    rateLimited,
    error,
  };
}

export async function runCodexReview(opts) {
  const bin = findCodexBinary();
  const args = buildCodexReviewArgs(opts);
  const spawnArgs = [...(bin.prefixArgs || []), ...args];

  if (opts.dryRun) {
    return {
      ok: true,
      dryRun: true,
      binary: bin,
      args: spawnArgs,
      summary: '[Dry-Run] 未实际调用 codex review，仅校验命令与参数拼装。',
      durationMs: 0,
      rateLimited: false,
      error: '',
    };
  }

  if (!bin.found) {
    return {
      ok: false,
      dryRun: false,
      binary: bin,
      args: spawnArgs,
      summary: '',
      durationMs: 0,
      rateLimited: false,
      error: '未在本机找到 codex 可执行文件。',
    };
  }

  const res = await spawnCommand(bin.command, spawnArgs, {
    cwd: opts.cwd,
    timeoutMs: opts.timeoutMs || 10 * 60 * 1000,
  });

  const combinedErr = `${res.stderr || ''}`;
  const rateLimited = /usage_limit|rate.?limit|quota|429/i.test(combinedErr);
  const ok = res.exitCode === 0 && !res.timedOut && !rateLimited;
  const summary = (res.stdout || '').trim();

  return {
    ok,
    dryRun: false,
    binary: bin,
    args,
    summary: summary || (ok ? 'Code Review 完成，未发现阻塞性问题。' : ''),
    durationMs: res.durationMs,
    rateLimited,
    error: ok ? '' : rateLimited ? 'Codex 额度/限流触发' : combinedErr.slice(0, 400) || `退出码 ${res.exitCode}`,
  };
}

// Codex 反向派单给 Antigravity：尝试通过本地 ConversationService 自动创建对话，失败则安全降级为面板待承接队列
export async function dispatchToAntigravity({ runtime, title, prompt, model = '', dryRun = false }) {
  if (dryRun) {
    return {
      dispatched: false,
      dryRun: true,
      conversationId: '',
      mode: 'dry_run',
      note: '[Dry-Run] 已验证任务入队格式，未实际向 Antigravity 发起对话。',
    };
  }

  if (!runtime?.ls_address || !runtime?.csrf_token) {
    return {
      dispatched: false,
      dryRun: false,
      conversationId: '',
      mode: 'queued_for_panel',
      note: '当前未检测到运行中的 Antigravity 本地连接信息，任务已写入「榫合 | Tenmor」待承接队列，打开侧边栏点击「承接任务」即可执行。',
    };
  }

  try {
    const body = {
      title: title || '来自 Codex 的协作派单',
      tags: ['agent-collab', 'from-codex'],
      prompt: [{ text: prompt }],
    };
    if (runtime.project_id) body.projectId = runtime.project_id;
    if (model) body.model = model;

    const resp = await fetch(`http://${runtime.ls_address}/product.v1.ConversationService/CreateConversation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': runtime.csrf_token,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      return {
        dispatched: false,
        dryRun: false,
        conversationId: '',
        mode: 'queued_for_panel',
        note: `本地唤醒 Antigravity 返回 HTTP ${resp.status}（${txt.slice(0, 120)}），任务已安全留存在侧边栏待承接队列。`,
      };
    }

    const data = await resp.json().catch(() => ({}));
    const convId = data?.conversation?.id || '';
    return {
      dispatched: true,
      dryRun: false,
      conversationId: convId,
      mode: 'live_conversation',
      note: convId
        ? `已通过 Antigravity 本地服务自动拉起协作对话（ID: ${convId}）。`
        : '已向 Antigravity 本地服务投递协作任务。',
    };
  } catch (err) {
    return {
      dispatched: false,
      dryRun: false,
      conversationId: '',
      mode: 'queued_for_panel',
      note: `Antigravity 当前未在线或端口已变更（${err.message}），任务已保存在「榫合 | Tenmor」待承接队列。`,
    };
  }
}
