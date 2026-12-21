import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT } from '../shared/io.mjs';
import { findCodexBinary } from '../plugin/server/runners.mjs';
import { findAgyBinary } from './local.mjs';

const execFileAsync = promisify(execFile);

const ACP_REGISTRY_URL = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json';
const CACHE_TTL_MS = 20000;
const REGISTRY_TTL_MS = 10 * 60 * 1000;

let scanCache = { at: 0, items: null };
let registryCache = { at: 0, items: [] };

/**
 * 解析 DeepSeek Harness 桌面端目录中的免壳 ACP 启动配置。
 * 使用 Electron 原生 ELECTRON_RUN_AS_NODE=1，避免走 cmd.exe 壳层。
 */
function resolveDshInstall(dir) {
  if (!dir || !fs.existsSync(dir)) return null;
  const exe = path.join(dir, 'DeepSeek Harness.exe');
  const cliJs = path.join(dir, 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js');
  const dshCmd = path.join(dir, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd');
  if (fs.existsSync(exe) && (fs.existsSync(dshCmd) || fs.existsSync(path.join(dir, 'resources', 'app.asar')))) {
    return {
      executable: exe,
      args: ['--expose-internals', cliJs, '--profile', 'acp'],
      env: { ELECTRON_RUN_AS_NODE: '1' },
      location: dir,
      source: 'DeepSeek Harness 桌面版（内置 ACP）',
    };
  }
  return null;
}

/**
 * 扫描常见单层工具目录（PATH、用户 Programs、Tenmor 所在父目录、注册表卸载项等）。
 * 全程轻量只读，绝不遍历全盘。
 */
async function collectSearchRoots() {
  const roots = new Set();
  const addIfDir = (p) => {
    if (!p || typeof p !== 'string') return;
    const clean = p.trim().replace(/^["']|["']$/g, '').replace(/[\\/]+$/, '');
    if (!clean) return;
    try {
      if (fs.statSync(clean, { throwIfNoEntry: false })?.isDirectory()) roots.add(clean);
    } catch {}
  };

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const parentOfRoot = path.dirname(ROOT);

  for (const base of [
    parentOfRoot,
    path.join(localAppData, 'Programs'),
    path.join(localAppData, 'Programs', 'DeepSeek Harness'),
    path.join(programFiles),
    path.join(os.homedir(), '.local', 'bin'),
    path.join(os.homedir(), '.cargo', 'bin'),
    path.join(appData, 'npm'),
  ]) {
    addIfDir(base);
  }

  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    addIfDir(dir);
  }

  // 补充扫描关键根目录下的一层子目录（如 D:\AI工具\dsh、%LOCALAPPDATA%\Programs\...）
  const oneLevelParents = [parentOfRoot, path.join(localAppData, 'Programs')].filter((d) => fs.existsSync(d));
  for (const parent of oneLevelParents) {
    try {
      for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
        if (entry.isDirectory()) addIfDir(path.join(parent, entry.name));
      }
    } catch {}
  }

  // Windows 下轻量查询当前用户卸载项中的安装路径（避免注册表全量扫描）
  if (process.platform === 'win32') {
    for (const hive of [
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
      'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    ]) {
      try {
        const { stdout } = await execFileAsync(
          'reg.exe',
          ['query', hive, '/s', '/v', 'InstallLocation'],
          { encoding: 'utf8', windowsHide: true, timeout: 2200, maxBuffer: 2 * 1024 * 1024 },
        );
        for (const line of String(stdout || '').split(/\r?\n/)) {
          const m = line.match(/InstallLocation\s+REG_(?:EXPAND_)?SZ\s+(.+)$/i);
          if (m) addIfDir(m[1]);
        }
      } catch {}
    }
  }

  return [...roots];
}

function isElectronDesktopApp(exePath) {
  if (!exePath) return false;
  const dir = path.dirname(exePath);
  const base = path.basename(exePath, path.extname(exePath));
  const markers = [
    'chrome_100_percent.pak',
    'resources.pak',
    'electron_wer.dll',
    'GeminiAppLauncher.exe',
    `Uninstall ${base}.exe`,
  ];
  if (markers.some((m) => fs.existsSync(path.join(dir, m)))) return true;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && /^app-\d/i.test(entry.name)) {
        const sub = path.join(dir, entry.name);
        if (fs.existsSync(path.join(sub, 'chrome_100_percent.pak')) || fs.existsSync(path.join(sub, 'resources', 'app.asar'))) {
          return true;
        }
      }
    }
  } catch {}
  return false;
}

/**
 * 从 npm 全局目录或 PATH 中的 .cmd shim 解析真实 JS 入口脚本，避免通过 cmd.exe 壳层启动。
 */
function findNpmPackageEntry(dirs, pkgNames = [], cmdNames = []) {
  for (const dir of dirs) {
    // 1. 直接检查 node_modules/<pkg>/package.json
    for (const pkg of pkgNames) {
      const pkgDir = path.join(dir, 'node_modules', ...pkg.split('/'));
      const pkgJsonPath = path.join(pkgDir, 'package.json');
      if (fs.statSync(pkgJsonPath, { throwIfNoEntry: false })?.isFile()) {
        try {
          const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
          let relBin = '';
          if (typeof pkgJson.bin === 'string') relBin = pkgJson.bin;
          else if (pkgJson.bin && typeof pkgJson.bin === 'object') {
            relBin = cmdNames.map((n) => pkgJson.bin[n]).find(Boolean) || Object.values(pkgJson.bin)[0] || '';
          }
          if (relBin) {
            const full = path.resolve(pkgDir, relBin);
            if (fs.statSync(full, { throwIfNoEntry: false })?.isFile()) {
              return { entry: full, location: dir, source: `本机 npm 全局包 (${pkg})` };
            }
          }
        } catch {}
      }
    }
    // 2. 检查 npm 生成的 <name>.cmd shim
    for (const cmdName of cmdNames) {
      const cmdFile = path.join(dir, `${cmdName}.cmd`);
      if (!fs.statSync(cmdFile, { throwIfNoEntry: false })?.isFile()) continue;
      try {
        const raw = fs.readFileSync(cmdFile, 'utf8');
        const m = raw.match(/%dp0%\\([^"'\r\n]+\.(?:m?js|cjs))/i);
        if (m) {
          const jsPath = path.resolve(dir, m[1]);
          if (fs.statSync(jsPath, { throwIfNoEntry: false })?.isFile()) {
            return { entry: jsPath, location: dir, source: `本机 CLI (${cmdName}.cmd)` };
          }
        }
      } catch {}
    }
  }
  return null;
}

function findExeInDirs(dirs, names, { skipElectron = false } = {}) {
  const lowerNames = names.map((n) => n.toLowerCase());
  const valid = (full) => fs.statSync(full, { throwIfNoEntry: false })?.isFile() && (!skipElectron || !isElectronDesktopApp(full));
  for (const dir of dirs) {
    for (const name of names) {
      const full = path.join(dir, name);
      if (valid(full)) return full;
    }
    // 也检查常见的 bin 子目录
    const binDir = path.join(dir, 'bin');
    if (fs.statSync(binDir, { throwIfNoEntry: false })?.isDirectory()) {
      for (const name of names) {
        const full = path.join(binDir, name);
        if (valid(full)) return full;
      }
    }
    // 兼容 VS Code 等嵌套 shim（例如 copilot-shim\copilot.exe）
    const shimDir = path.join(dir, 'copilot-shim');
    if (lowerNames.includes('copilot.exe') && fs.statSync(shimDir, { throwIfNoEntry: false })?.isDirectory()) {
      const full = path.join(shimDir, 'copilot.exe');
      if (valid(full)) return full;
    }
  }
  return '';
}

const KNOWN_CATALOG = [
  {
    id: 'deepseek-harness',
    name: 'DeepSeek Harness',
    aliases: ['dsh', 'deepseek', 'deepseek harness', 'deepseek-harness', 'ds', 'harness'],
    protocol: 'ACP',
    kind: 'acp',
    summary: 'DeepSeek 官方插件化 Agent Harness，原生支持标准 ACP 协议。',
    installHint: '安装 DeepSeek Harness 桌面端或 dsh CLI 后即可一键连接（自动启用 --profile acp）。',
    probe(dirs) {
      for (const d of dirs) {
        const hit = resolveDshInstall(d);
        if (hit) return hit;
      }
      const exe = findExeInDirs(dirs, ['dsh.exe']);
      if (exe) return { executable: exe, args: ['--profile', 'acp'], env: {}, location: path.dirname(exe), source: '本机 dsh CLI' };
      return null;
    },
  },
  {
    id: 'claude-code-acp',
    name: 'Claude Code',
    aliases: ['claude', 'claude code', 'claude-code', 'anthropic', 'claude-agent-acp', 'cc'],
    protocol: 'ACP',
    kind: 'acp',
    summary: 'Anthropic Claude Code 的标准 ACP 适配端。',
    installHint: '安装 npm i -g @agentclientprotocol/claude-agent-acp 或独立可执行版后自动识别。',
    probe(dirs) {
      const exe = findExeInDirs(dirs, ['claude-agent-acp.exe', 'claude-code-acp.exe', 'claude-acp.exe'], { skipElectron: true });
      if (exe) return { executable: exe, args: [], env: {}, location: path.dirname(exe), source: '本机 Claude ACP' };
      const npmHit = findNpmPackageEntry(dirs, ['@agentclientprotocol/claude-agent-acp', '@zed-industries/claude-code-acp'], ['claude-agent-acp', 'claude-code-acp']);
      if (npmHit) return { executable: npmHit.entry, args: [], env: {}, location: npmHit.location, source: npmHit.source };
      return null;
    },
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    aliases: ['gemini', 'gemini cli', 'google gemini', 'gemini-cli'],
    protocol: 'ACP',
    kind: 'acp',
    summary: 'Google 开源命令行智能体 @google/gemini-cli，原生支持 --acp 协议模式。',
    installHint: '运行 npm install -g @google/gemini-cli 安装后即可一键连接（支持 --acp）。',
    probe(dirs) {
      const exe = findExeInDirs(dirs, ['gemini.exe', 'gemini-cli.exe'], { skipElectron: true });
      if (exe) return { executable: exe, args: ['--acp'], env: {}, location: path.dirname(exe), source: '本机 Gemini CLI' };
      const npmHit = findNpmPackageEntry(dirs, ['@google/gemini-cli'], ['gemini']);
      if (npmHit) return { executable: npmHit.entry, args: ['--acp'], env: {}, location: npmHit.location, source: npmHit.source };
      return null;
    },
  },
  {
    id: 'gemini-desktop',
    name: 'Google Gemini Desktop',
    aliases: ['gemini', 'google gemini', 'gemini desktop', 'gemini app'],
    protocol: '暂未开放 ACP',
    kind: 'unsupported',
    summary: '检测到本机 Google Gemini 桌面应用，但该桌面客户端暂未开放标准 ACP 协议入口。',
    installHint: '如需使用 Gemini 模型，可直接使用内置 Antigravity，或运行 npm install -g @google/gemini-cli 安装开源 Gemini CLI。',
    probe(dirs) {
      for (const d of dirs) {
        const exe = path.join(d, 'Gemini.exe');
        if (fs.statSync(exe, { throwIfNoEntry: false })?.isFile() && isElectronDesktopApp(exe)) {
          return {
            executable: exe,
            args: [],
            env: {},
            location: d,
            source: '本机桌面应用（无 ACP 入口）',
            unsupportedReason: '检测到 Google Gemini 桌面应用（非命令行版 Gemini CLI），当前未开放标准 ACP 接口。如需命令行接入，请安装 npm install -g @google/gemini-cli。',
          };
        }
      }
      return null;
    },
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    aliases: ['opencode', 'open code', 'open-code'],
    protocol: 'ACP',
    kind: 'acp',
    summary: '开源终端编码智能体 OpenCode，原生支持 opencode acp。',
    installHint: '安装 OpenCode（opencode.exe）后即可一键接入。',
    probe(dirs) {
      const exe = findExeInDirs(dirs, ['opencode.exe']);
      if (exe) return { executable: exe, args: ['acp'], env: {}, location: path.dirname(exe), source: '本机 OpenCode' };
      return null;
    },
  },
  {
    id: 'copilot-cli',
    name: 'GitHub Copilot CLI',
    aliases: ['copilot', 'github copilot', 'gh copilot', 'copilot-cli'],
    protocol: 'ACP',
    kind: 'acp',
    summary: 'GitHub Copilot CLI 代理端，支持标准 ACP 协议。',
    installHint: '安装 GitHub Copilot CLI（copilot.exe）后自动识别。',
    probe(dirs) {
      const exe = findExeInDirs(dirs, ['copilot.exe']);
      if (exe) return { executable: exe, args: ['--acp'], env: {}, location: path.dirname(exe), source: '本机 Copilot CLI' };
      return null;
    },
  },
  {
    id: 'qwen-code',
    name: 'Qwen Code',
    aliases: ['qwen', 'qwen code', 'qwen-code', '千问', '通义'],
    protocol: 'ACP',
    kind: 'acp',
    summary: '通义千问开源编码智能体 Qwen Code（ACP 模式）。',
    installHint: '运行 npm install -g @qwen-code/qwen-code 或安装独立程序后自动识别。',
    probe(dirs) {
      const exe = findExeInDirs(dirs, ['qwen.exe', 'qwen-code.exe'], { skipElectron: true });
      if (exe) return { executable: exe, args: ['--acp'], env: {}, location: path.dirname(exe), source: '本机 Qwen Code' };
      const npmHit = findNpmPackageEntry(dirs, ['@qwen-code/qwen-code'], ['qwen']);
      if (npmHit) return { executable: npmHit.entry, args: ['--acp'], env: {}, location: npmHit.location, source: npmHit.source };
      return null;
    },
  },
  {
    id: 'goose',
    name: 'Goose',
    aliases: ['goose', 'block goose'],
    protocol: 'ACP',
    kind: 'acp',
    summary: 'Block 开源本地 Agent Goose，支持 goose acp。',
    installHint: '安装 Goose CLI（goose.exe）后即可自动接入。',
    probe(dirs) {
      const exe = findExeInDirs(dirs, ['goose.exe']);
      if (exe) return { executable: exe, args: ['acp'], env: {}, location: path.dirname(exe), source: '本机 Goose' };
      return null;
    },
  },
  {
    id: 'kiro-cli',
    name: 'Kiro CLI',
    aliases: ['kiro', 'kiro cli', 'kiro-cli', 'aws kiro'],
    protocol: 'ACP',
    kind: 'acp',
    summary: 'Kiro 命令行智能体，支持 ACP 协议。',
    installHint: '安装 Kiro CLI 后自动识别。',
    probe(dirs) {
      const exe = findExeInDirs(dirs, ['kiro-cli.exe', 'kiro.exe']);
      if (exe) return { executable: exe, args: ['acp'], env: {}, location: path.dirname(exe), source: '本机 Kiro CLI' };
      return null;
    },
  },
  {
    id: 'kimi-desktop',
    name: 'Kimi Desktop',
    aliases: ['kimi', 'moonshot', '月之暗面'],
    protocol: '暂未开放 ACP',
    kind: 'unsupported',
    summary: '检测到本机 Kimi 桌面端，但当前版本未暴露标准 ACP 协议入口。',
    installHint: '如需接入 Kimi 模型分析与审阅，可通过「添加模型服务」使用 Moonshot OpenAI 兼容 API。',
    probe(dirs) {
      for (const d of dirs) {
        const direct = path.join(d, 'Kimi.exe');
        const nested = path.join(d, 'kimi-desktop', 'Kimi.exe');
        if (fs.statSync(direct, { throwIfNoEntry: false })?.isFile()) {
          return { executable: direct, args: [], env: {}, location: d, source: '本机桌面应用（无 ACP 入口）', unsupportedReason: '当前桌面版未提供标准 ACP 接口，建议通过「模型服务」接入 Kimi API' };
        }
        if (fs.statSync(nested, { throwIfNoEntry: false })?.isFile()) {
          return { executable: nested, args: [], env: {}, location: path.dirname(nested), source: '本机桌面应用（无 ACP 入口）', unsupportedReason: '当前桌面版未提供标准 ACP 接口，建议通过「模型服务」接入 Kimi API' };
        }
      }
      return null;
    },
  },
];

async function fetchAcpRegistryCatalog() {
  if (Date.now() - registryCache.at < REGISTRY_TTL_MS && registryCache.items.length) {
    return registryCache.items;
  }
  try {
    const resp = await fetch(ACP_REGISTRY_URL, { signal: AbortSignal.timeout(2500) });
    if (!resp.ok) return registryCache.items;
    const data = await resp.json();
    const list = Array.isArray(data) ? data : Array.isArray(data?.agents) ? data.agents : [];
    const mapped = list
      .filter((a) => a && (a.id || a.name))
      .slice(0, 60)
      .map((a) => ({
        id: 'reg:' + String(a.id || a.name).toLowerCase().replace(/[^a-z0-9-_]+/g, '-'),
        name: String(a.name || a.id),
        aliases: [String(a.id || ''), String(a.name || ''), ...(Array.isArray(a.tags) ? a.tags : [])].filter(Boolean),
        protocol: 'ACP Registry',
        kind: 'acp',
        summary: String(a.description || '来自官方 ACP Registry 的兼容智能体。').slice(0, 160),
        installHint: a.repository || a.homepage || '可从 ACP 官方 Registry 安装后使用。',
        detected: false,
        supported: true,
        fromRegistry: true,
      }));
    registryCache = { at: Date.now(), items: mapped };
    return mapped;
  } catch {
    return registryCache.items;
  }
}

function scoreMatch(item, query) {
  if (!query) return item.detected ? 100 : 10;
  const q = query.trim().toLowerCase();
  const tokens = q.split(/\s+/).filter(Boolean);
  const name = String(item.name || '').toLowerCase();
  const aliases = (item.aliases || []).map((a) => String(a).toLowerCase());
  const hay = [name, ...aliases, String(item.summary || '').toLowerCase(), String(item.location || '').toLowerCase()].join(' ');
  if (!tokens.every((t) => hay.includes(t))) return 0;
  let score = item.detected ? 80 : 20;
  if (name === q || aliases.includes(q)) score += 60;
  else if (name.startsWith(q) || aliases.some((a) => a.startsWith(q))) score += 40;
  else if (name.includes(q)) score += 25;
  if (item.supported) score += 10;
  return score;
}

/**
 * 扫描并按名称搜索本机与生态中的 Agent / Harness。
 */
export async function discoverLocalAgents({ query = '', force = false, includeRegistry = false, existingConnections = [] } = {}) {
  const nowTs = Date.now();
  let scanned = scanCache.items;
  if (force || !scanned || nowTs - scanCache.at > CACHE_TTL_MS) {
    const dirs = await collectSearchRoots();
    const results = [];

    // 1. 内置三大引擎（方便用户搜 codex / antigravity / pi 时直接命中）
    const codexBin = findCodexBinary();
    results.push({
      id: 'builtin:codex',
      builtinId: 'codex',
      name: 'Codex',
      aliases: ['codex', 'openai', 'openai codex', 'gpt'],
      protocol: 'App Server',
      kind: 'builtin',
      summary: '内置 OpenAI Codex 引擎（App Server / CLI）。',
      detected: Boolean(codexBin?.found),
      supported: true,
      location: codexBin?.found ? codexBin.command : '',
      source: codexBin?.found ? '内置引擎 · 本机已安装' : '内置引擎',
    });

    const agyBin = findAgyBinary();
    results.push({
      id: 'builtin:antigravity',
      builtinId: 'antigravity',
      name: 'Antigravity',
      aliases: ['antigravity', 'agy', 'gemini', 'google'],
      protocol: 'ACP / 桌面桥',
      kind: 'builtin',
      summary: '内置 Antigravity 引擎（支持 ACP CLI 与桌面桥）。',
      detected: Boolean(agyBin),
      supported: true,
      location: agyBin || '',
      source: agyBin ? '内置引擎 · 已找到 agy' : '内置引擎',
    });

    const piInstalled = fs.existsSync(path.join(os.homedir(), '.pi', 'agent', 'install', 'current-version'));
    results.push({
      id: 'builtin:pi',
      builtinId: 'pi',
      name: 'Pi',
      aliases: ['pi', 'pi coding agent', 'pi-rpc'],
      protocol: 'Pi RPC',
      kind: 'builtin',
      summary: '内置 Pi Coding Agent（Pi RPC 协议）。',
      detected: piInstalled,
      supported: true,
      location: piInstalled ? path.join(os.homedir(), '.pi', 'agent', 'install') : '',
      source: piInstalled ? '内置引擎 · 本机已安装' : '内置引擎',
    });

    // 2. 外部已知 Agent / Harness 探测
    for (const entry of KNOWN_CATALOG) {
      let hit = null;
      try {
        hit = entry.probe(dirs);
      } catch {}
      results.push({
        id: entry.id,
        name: entry.name,
        aliases: entry.aliases,
        protocol: entry.protocol,
        kind: entry.kind,
        summary: hit?.unsupportedReason || entry.summary,
        installHint: entry.installHint,
        detected: Boolean(hit),
        supported: entry.kind === 'acp' && !hit?.unsupportedReason,
        executable: hit?.executable || '',
        args: hit?.args || [],
        env: hit?.env || {},
        location: hit?.location || '',
        source: hit?.source || (entry.kind === 'acp' ? '标准 ACP 目录' : '本地应用'),
      });
    }

    scanCache = { at: nowTs, items: results };
    scanned = results;
  }

  let pool = [...scanned];
  if (includeRegistry) {
    const remote = await fetchAcpRegistryCatalog();
    const existingNames = new Set(pool.map((x) => x.name.toLowerCase()));
    for (const r of remote) {
      if (!existingNames.has(r.name.toLowerCase())) pool.push(r);
    }
  }

  const existingExes = new Set(
    (existingConnections || [])
      .filter((c) => !c.disabled && c.executable)
      .map((c) => path.resolve(c.executable).toLowerCase()),
  );
  const existingNames = new Set(
    (existingConnections || [])
      .filter((c) => !c.disabled)
      .map((c) => String(c.name || '').toLowerCase()),
  );

  const enriched = pool.map((item) => {
    const conn = item.builtinId
      ? (existingConnections || []).find((c) => c.id === item.builtinId)
      : (existingConnections || []).find(
          (c) =>
            !c.disabled &&
            ((item.executable && c.executable && path.resolve(c.executable).toLowerCase() === path.resolve(item.executable).toLowerCase()) ||
              c.name.toLowerCase() === item.name.toLowerCase()),
        );
    const alreadyAdded = Boolean(
      conn && !conn.disabled && (item.builtinId || existingNames.has(item.name.toLowerCase()) || (item.executable && existingExes.has(path.resolve(item.executable).toLowerCase()))),
    );
    return {
      ...item,
      alreadyAdded,
      connectionId: conn?.id || '',
      connectionDisabled: Boolean(conn?.disabled),
      score: scoreMatch(item, query),
    };
  });

  const filtered = query.trim() ? enriched.filter((x) => x.score > 0) : enriched;
  filtered.sort((a, b) => {
    if (a.detected !== b.detected) return a.detected ? -1 : 1;
    if (a.supported !== b.supported) return a.supported ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    return a.name.localeCompare(b.name);
  });

  return filtered.map(({ score, ...rest }) => rest);
}

export function clearDiscoveryCache() {
  scanCache = { at: 0, items: null };
}
