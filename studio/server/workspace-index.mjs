import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// 工作区文件索引、异步 Git Diff 提取、项目规则识别与本机技能扫描（纯本地只读，0 模型额度消耗）

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '__pycache__',
  '.venv',
  'venv',
  '.cache',
  'target',
  'bin',
  'obj',
]);

const sameDir = (a, b) =>
  !!a && !!b && path.resolve(a).replace(/[\\/]+$/, '').toLowerCase() === path.resolve(b).replace(/[\\/]+$/, '').toLowerCase();

const isInsideOrSame = (parent, child) => {
  const p = path.resolve(parent).replace(/[\\/]+$/, '');
  const c = path.resolve(child).replace(/[\\/]+$/, '');
  const rel = path.relative(p, c);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/**
 * 异步列出工作区内相对文件路径，支持按关键词过滤（不阻塞事件循环）。
 */
export async function listWorkspaceFilesAsync(cwd, query = '', limit = 150) {
  const root = String(cwd || '').trim();
  if (!root || !fs.existsSync(root)) return [];

  const q = String(query || '').trim().toLowerCase();
  const results = [];
  const stack = [root];
  const maxScanned = 4000;
  let scanned = 0;

  while (stack.length > 0 && results.length < limit && scanned < maxScanned) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (scanned >= maxScanned || results.length >= limit) break;
      scanned += 1;
      const name = entry.name;
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(name) && !name.startsWith('.')) {
          stack.push(path.join(current, name));
        }
        continue;
      }
      if (!entry.isFile()) continue;
      const fullPath = path.join(current, name);
      const rel = path.relative(root, fullPath).replace(/\\/g, '/');
      if (!q || rel.toLowerCase().includes(q)) {
        results.push({ path: rel, full_path: fullPath, name });
      }
    }
  }

  return results.sort((a, b) => a.path.localeCompare(b.path));
}

// 兼容旧同步调用方
export function listWorkspaceFiles(cwd, query = '', limit = 150) {
  const root = String(cwd || '').trim();
  if (!root || !fs.existsSync(root)) return [];

  const q = String(query || '').trim().toLowerCase();
  const results = [];
  const stack = [root];
  const maxScanned = 3500;
  let scanned = 0;

  while (stack.length > 0 && results.length < limit && scanned < maxScanned) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (scanned >= maxScanned || results.length >= limit) break;
      scanned += 1;
      const name = entry.name;
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(name) && !name.startsWith('.')) {
          stack.push(path.join(current, name));
        }
        continue;
      }
      if (!entry.isFile()) continue;
      const fullPath = path.join(current, name);
      const rel = path.relative(root, fullPath).replace(/\\/g, '/');
      if (!q || rel.toLowerCase().includes(q)) {
        results.push({ path: rel, full_path: fullPath, name });
      }
    }
  }

  return results.sort((a, b) => a.path.localeCompare(b.path));
}

function parseSkillFrontmatter(skillMdPath) {
  try {
    const raw = fs.readFileSync(skillMdPath, 'utf8');
    const head = raw.slice(0, 2400);
    const fm = head.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fm) return { name: '', description: '' };
    const block = fm[1];
    const nameMatch = block.match(/^name:\s*(.+)$/m);
    const descMatch = block.match(/^description:\s*(?:>-\s*\r?\n([\s\S]*?)|(.+))$/m);
    const name = nameMatch ? nameMatch[1].trim().replace(/^["']|["']$/g, '') : '';
    let description = '';
    if (descMatch) {
      description = (descMatch[1] || descMatch[2] || '').replace(/\s+/g, ' ').trim().replace(/^["']|["']$/g, '');
    }
    return { name, description };
  } catch {
    return { name: '', description: '' };
  }
}

function scanSkillDir(dirPath, sourceLabel, outMap) {
  if (!dirPath || !fs.existsSync(dirPath)) return;
  let entries = [];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillMd = path.join(dirPath, entry.name, 'SKILL.md');
    if (!fs.existsSync(skillMd)) continue;
    const meta = parseSkillFrontmatter(skillMd);
    const id = meta.name || entry.name;
    if (!outMap.has(id)) {
      outMap.set(id, {
        id,
        name: id,
        description: (meta.description || '本地技能').slice(0, 180),
        source: sourceLabel,
        path: skillMd,
      });
    }
  }
}

let cachedSkills = { at: 0, data: null };

export function listLocalSkills({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedSkills.data && now - cachedSkills.at < 60000) {
    return cachedSkills.data;
  }
  const home = os.homedir();
  const skillsMap = new Map();

  scanSkillDir(path.join(home, '.agents', 'skills'), '全局技能', skillsMap);
  scanSkillDir(path.join(home, '.gemini', 'antigravity', 'builtin', 'skills'), 'Antigravity 内置', skillsMap);

  const pluginsDir = path.join(home, '.gemini', 'config', 'plugins');
  if (fs.existsSync(pluginsDir)) {
    try {
      for (const p of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
        if (p.isDirectory()) {
          scanSkillDir(path.join(pluginsDir, p.name, 'skills'), `插件:${p.name}`, skillsMap);
        }
      }
    } catch {
      // 忽略
    }
  }

  scanSkillDir(path.join(home, '.codex', 'skills'), 'Codex 技能', skillsMap);

  const result = Array.from(skillsMap.values()).sort((a, b) => a.name.localeCompare(b.name));
  cachedSkills = { at: now, data: result };
  return result;
}

export function listKnownWorkspaces(store) {
  const seen = new Map();
  const defaultWs = store.getStudioConfig().default_workspace;
  const roomsDir = path.join(store.defaultWorkspace || defaultWs, 'rooms');
  const addPath = (rawPath, source) => {
    const clean = String(rawPath || '').trim().replace(/[\\/]+$/, '');
    if (!clean) return;
    if (isInsideOrSame(roomsDir, clean)) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    try {
      if (fs.existsSync(clean) && fs.statSync(clean).isDirectory()) {
        seen.set(key, {
          path: clean,
          name: path.basename(clean) || clean,
          source,
        });
      }
    } catch {
      // 忽略无效路径
    }
  };

  for (const w of store.getStudioConfig().recent_workspaces || []) {
    addPath(w, '最近使用');
  }
  for (const t of store.listThreads({ includeArchived: true })) {
    if (t.workspace && !t.unassigned) addPath(t.workspace, '历史协作');
  }

  const codexCfg = path.join(os.homedir(), '.codex', 'config.toml');
  if (fs.existsSync(codexCfg)) {
    try {
      const raw = fs.readFileSync(codexCfg, 'utf8');
      const matches = raw.matchAll(/^\[projects\.'([^']+)'\]/gm);
      for (const m of matches) {
        addPath(m[1], 'Codex 项目');
      }
    } catch {
      // 忽略读取异常
    }
  }

  addPath(defaultWs, '默认工作区');
  return Array.from(seen.values());
}

/**
 * 异步执行 git 命令（不阻塞主线程事件循环）。
 */
export async function runGitAsync(cwd, args, timeout = 8000) {
  try {
    const { stdout, stderr } = await execFileAsync(
      'git',
      ['-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', '--literal-pathspecs', ...args],
      {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
        timeout,
        maxBuffer: 8 * 1024 * 1024,
      },
    );
    return { status: 0, stdout: stdout || '', stderr: stderr || '' };
  } catch (err) {
    return {
      status: typeof err.code === 'number' ? err.code : 1,
      stdout: typeof err.stdout === 'string' ? err.stdout : '',
      stderr: typeof err.stderr === 'string' ? err.stderr : err.message || '',
    };
  }
}

/**
 * 机器可靠解析 `git status --porcelain=v2 -z` 输出，完整支持重命名、中文、空格和特殊字符。
 */
export function parsePorcelainV2Z(raw) {
  if (!raw) return [];
  const tokens = raw.split('\0');
  const entries = [];
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    if (!entry) continue;
    const tag = entry[0];
    if (tag === '?') {
      const p = entry.slice(2);
      if (p) entries.push({ status: '??', path: p, old_path: '' });
    } else if (tag === '1') {
      // 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>
      const m = entry.match(/^1\s+(\S{2})\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+([\s\S]+)$/);
      if (m) {
        const code = m[1].replace(/\./g, '') || 'M';
        entries.push({ status: code, path: m[2], old_path: '' });
      }
    } else if (tag === '2') {
      // 2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\0<origPath>
      const m = entry.match(/^2\s+(\S{2})\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+([\s\S]+)$/);
      const origPath = tokens[++i] || '';
      if (m) {
        const code = m[1].replace(/\./g, '') || 'R';
        entries.push({ status: code, path: m[2], old_path: origPath });
      }
    } else if (tag === 'u') {
      // u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>
      const m = entry.match(/^u\s+(\S{2})\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+([\s\S]+)$/);
      if (m) entries.push({ status: 'U', path: m[2], old_path: '' });
    }
  }
  return entries;
}

/**
 * 异步获取工作区 Git 状态与单文件 Diff：
 * - 使用 porcelain=v2 -z 精确解析重命名与特殊路径
 * - 校验 repo_root 防止自由会话或子目录意外穿透到上层无关 Git 仓库
 * - 区分展示截断（24k）与 full=true 完整补丁（供附加材料/审阅批注）
 */
export async function getWorkspaceDiffAsync(cwd, targetFile = '', { full = false, unassigned = false } = {}) {
  const root = String(cwd || '').trim();
  if (!root || !fs.existsSync(root)) {
    return { is_git: false, files: [], total_files: 0, selected_file: '', diff: '', stat: '', head: '', truncated: false };
  }

  const top = await runGitAsync(root, ['rev-parse', '--show-toplevel']);
  if (top.status !== 0 || !top.stdout.trim()) {
    return { is_git: false, files: [], total_files: 0, selected_file: '', diff: '', stat: '当前目录不是 Git 仓库', head: '', truncated: false };
  }
  const repoRoot = path.resolve(top.stdout.trim());

  // 自由会话或上层穿透防护：工作区必须是仓库本身，或是已明确绑定项目内的子目录（自由会话绝不展示上层仓库）
  if (unassigned && !sameDir(repoRoot, root)) {
    return {
      is_git: false,
      files: [],
      total_files: 0,
      selected_file: '',
      diff: '',
      stat: '无项目归属会话已隔离，不自动读取上层 Git 仓库',
      head: '',
      truncated: false,
      isolated_from_parent: true,
    };
  }

  const [headRes, stRes, numRes, statRes] = await Promise.all([
    runGitAsync(root, ['rev-parse', '--short', 'HEAD']),
    runGitAsync(root, ['status', '--porcelain=v2', '-z', '--untracked-files=all']),
    runGitAsync(root, ['diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--numstat', '-z']),
    runGitAsync(root, ['diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--stat']),
  ]);

  if (stRes.status !== 0) {
    return {
      is_git: true,
      error: `读取 Git 状态失败：${stRes.stderr.slice(0, 240) || '未知错误'}`,
      files: [],
      total_files: 0,
      selected_file: '',
      diff: '',
      stat: '',
      head: '',
      truncated: false,
    };
  }

  const hasHead = headRes.status === 0 && Boolean(headRes.stdout.trim());
  const head = hasHead ? headRes.stdout.trim() : '';

  // 若无 HEAD（全新初始化仓库），改用不带 HEAD 的 numstat
  let numStdout = numRes.status === 0 ? numRes.stdout : '';
  if (!hasHead) {
    const fallbackNum = await runGitAsync(root, ['diff', '--no-ext-diff', '--no-textconv', '--cached', '--numstat', '-z']);
    if (fallbackNum.status === 0) numStdout = fallbackNum.stdout;
  }

  const numMap = new Map();
  if (numStdout) {
    const parts = numStdout.split('\0');
    for (let i = 0; i < parts.length; i++) {
      const token = parts[i];
      if (!token) continue;
      const fields = token.split('\t');
      if (fields.length >= 3) {
        const added = fields[0] === '-' ? 0 : Number(fields[0]) || 0;
        const removed = fields[1] === '-' ? 0 : Number(fields[1]) || 0;
        let filePath = fields[2];
        if (!filePath && i + 2 < parts.length) {
          // rename format in -z: <add>\t<del>\t\0<old>\0<new>
          i += 2;
          filePath = parts[i];
        }
        if (filePath) numMap.set(filePath, { added, removed });
      }
    }
  }

  const parsed = parsePorcelainV2Z(stRes.stdout);
  const allFiles = parsed.map((entry) => {
    const counts = numMap.get(entry.path) || { added: 0, removed: 0 };
    return {
      status: entry.status,
      path: entry.path,
      ...(entry.old_path ? { old_path: entry.old_path } : {}),
      added: counts.added,
      removed: counts.removed,
    };
  });

  const totalFiles = allFiles.length;
  const maxList = full ? 500 : 120;
  const files = allFiles.slice(0, maxList);
  const chosenEntry = allFiles.find((x) => x.path === targetFile) || files[0] || null;
  const chosen = chosenEntry?.path || '';

  let diffText = '';
  let truncated = false;
  if (chosen) {
    if (chosenEntry.status === '??') {
      const abs = path.join(repoRoot, chosen);
      try {
        const lst = await fsp.lstat(abs);
        if (!lst.isFile() || lst.size > 2e6) throw Error('oversize');
        const realRoot = await fsp.realpath(repoRoot);
        const realAbs = await fsp.realpath(abs);
        if (path.relative(realRoot, realAbs).startsWith('..')) throw Error('escape');
        const rawContent = await fsp.readFile(abs, 'utf8');
        if (rawContent.includes('\0')) throw Error('binary');
        const cap = full ? 180000 : 20000;
        truncated = rawContent.length > cap;
        const body = rawContent.slice(0, cap);
        const addedLines = body.split(/\r?\n/).map((l) => `+${l}`).join('\n');
        diffText = `--- /dev/null\n+++ b/${chosen}\n@@ -0,0 +1,${body.split(/\r?\n/).length} @@\n${addedLines}`;
        if (truncated) diffText += '\n...（新增文件较长，当前展示前部预览；附加材料或批注时可读取完整内容）';
      } catch {
        diffText = '[二进制或不可读的新增文件]';
      }
    } else {
      const diffArgs = hasHead
        ? ['diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--', chosen]
        : ['diff', '--no-ext-diff', '--no-textconv', '--', chosen];
      let dfRes = await runGitAsync(repoRoot, diffArgs);
      let rawDiff = (dfRes.stdout || '').trim();
      if (!rawDiff && hasHead) {
        const plain = await runGitAsync(repoRoot, ['diff', '--no-ext-diff', '--no-textconv', '--', chosen]);
        rawDiff = (plain.stdout || '').trim();
      }
      if (!rawDiff) {
        const staged = await runGitAsync(repoRoot, ['diff', '--no-ext-diff', '--no-textconv', '--cached', '--', chosen]);
        rawDiff = (staged.stdout || '').trim();
      }
      const cap = full ? 240000 : 32000;
      if (rawDiff.length > cap) {
        truncated = true;
        diffText = `${rawDiff.slice(0, cap)}\n...（Diff 过长，当前为前 ${Math.round(cap / 1000)}K 字符预览）`;
      } else {
        diffText = rawDiff;
      }
    }
  }

  return {
    is_git: true,
    repo_root: repoRoot,
    head,
    files,
    total_files: totalFiles,
    files_truncated: totalFiles > files.length,
    selected_file: chosen,
    diff: diffText || (files.length ? '该文件暂无文本 Diff（可能是权限或二进制变更）' : '工作区干净，暂无未提交改动'),
    truncated,
    stat: (statRes.stdout || '').trim(),
  };
}

// 兼容旧同步调用
export function getWorkspaceDiff(cwd, targetFile = '') {
  const root = String(cwd || '').trim();
  if (!root || !fs.existsSync(root)) return { is_git: false, files: [], selected_file: '', diff: '', stat: '' };
  const runSync = (args) =>
    spawnSync('git', ['-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', '--literal-pathspecs', ...args], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 6000,
      maxBuffer: 2 * 1024 * 1024,
    });
  const top = runSync(['rev-parse', '--show-toplevel']);
  if (top.status !== 0) return { is_git: false, files: [], selected_file: '', diff: '', stat: '当前目录不是 Git 仓库' };
  const st = runSync(['status', '--porcelain=v2', '-z', '--untracked-files=all']);
  const parsed = st.status === 0 ? parsePorcelainV2Z(st.stdout) : [];
  const files = parsed.slice(0, 80).map((e) => ({ status: e.status, path: e.path, old_path: e.old_path || undefined, added: 0, removed: 0 }));
  const chosen = files.find((x) => x.path === targetFile)?.path || files[0]?.path || '';
  let diffText = '';
  if (chosen) {
    const df = runSync(['diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--', chosen]);
    diffText = (df.stdout || '').trim().slice(0, 24000);
  }
  return { is_git: true, files, selected_file: chosen, diff: diffText || (files.length ? '该文件暂无文本 Diff' : '工作区干净'), stat: '' };
}

/**
 * 只读识别当前项目中的规则文件（AGENTS.md / CLAUDE.md / .cursorrules / .github/copilot-instructions.md），
 * 自由会话不自动继承外部项目规则。
 */
export async function detectProjectRules(cwd, { unassigned = false } = {}) {
  const root = String(cwd || '').trim();
  if (!root || unassigned || !fs.existsSync(root)) return [];
  const candidates = [
    { rel: 'AGENTS.md', scope: '项目根目录（Codex / 通用 Agent 规范）' },
    { rel: 'CLAUDE.md', scope: '项目根目录（Claude / 通用开发约定）' },
    { rel: '.github/copilot-instructions.md', scope: 'GitHub 仓库指令' },
    { rel: '.cursorrules', scope: '项目编码规范' },
  ];
  const found = [];
  for (const item of candidates) {
    const full = path.join(root, item.rel);
    try {
      const stat = await fsp.stat(full);
      if (!stat.isFile() || stat.size > 512 * 1024) continue;
      const text = await fsp.readFile(full, 'utf8');
      found.push({
        name: path.basename(item.rel),
        path: item.rel.replace(/\\/g, '/'),
        scope: item.scope,
        bytes: stat.size,
        preview: text.slice(0, 1200),
      });
    } catch {
      // 文件不存在则跳过
    }
  }
  return found;
}
