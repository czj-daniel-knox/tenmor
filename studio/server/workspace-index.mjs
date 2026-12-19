import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// 工作区文件索引、Git Diff 提取与本机技能目录扫描（纯本地只读，0 模型额度消耗）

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

/**
 * 递归列出工作区内相对文件路径，支持按关键词过滤。
 * @param {string} cwd
 * @param {string} query
 * @param {number} limit
 */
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
        results.push({
          path: rel,
          full_path: fullPath,
          name,
        });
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


/**
 * 扫描本机所有可用的 Antigravity / Agents / Codex 技能（带 60 秒内存缓存防磁盘卡顿）。
 */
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
  const addPath = (rawPath, source) => {
    const clean = String(rawPath || '').trim().replace(/[\\/]+$/, '');
    if (!clean) return;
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
    if (t.workspace) addPath(t.workspace, '历史协作');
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

  addPath(store.getStudioConfig().default_workspace, '默认工作区');
  return Array.from(seen.values());
}

function runGit(cwd, args) {
  return spawnSync('git', ['-c','core.quotepath=false','-c','core.fsmonitor=false','--literal-pathspecs',...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 6000,
    maxBuffer: 2 * 1024 * 1024,
  });
}

/**
 * 获取工作区 git status 文件列表与单文件 Unified Diff（对未跟踪文本文件也生成可读预览）。
 * @param {string} cwd
 * @param {string} targetFile
 */
export function getWorkspaceDiff(cwd, targetFile = '') {
  const root = String(cwd || '').trim();
  if (!root || !fs.existsSync(root)) {
    return { is_git: false, files: [], selected_file: '', diff: '', stat: '' };
  }

  const checkGit = runGit(root, ['rev-parse', '--is-inside-work-tree']);
  if (checkGit.status !== 0) {
    return { is_git: false, files: [], selected_file: '', diff: '', stat: '当前目录不是 Git 仓库' };
  }

  const st = runGit(root, ['status', '--short']);
  const dfStat = runGit(root, ['diff', '--no-ext-diff', '--no-textconv', '--stat']);
  const numStat = runGit(root, ['diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--numstat']);
  const numMap = new Map();
  if (numStat.status === 0 && numStat.stdout) {
    for (const line of numStat.stdout.split(/\r?\n/)) {
      const parts = line.split('\t');
      if (parts.length >= 3) {
        numMap.set(parts[2].trim(), {
          added: parts[0] === '-' ? 0 : Number(parts[0]) || 0,
          removed: parts[1] === '-' ? 0 : Number(parts[1]) || 0,
        });
      }
    }
  }

  const files =
    st.status === 0 && st.stdout
      ? st.stdout
          .split(/\r?\n/)
          .filter((l) => l.trim().length > 0)
          .map((line) => {
            const code = line.slice(0, 2).trim() || 'M';
            const filePath = line.slice(3).trim().replace(/^"(.*)"$/, '$1');
            const counts = numMap.get(filePath) || { added: 0, removed: 0 };
            return { status: code, path: filePath, added: counts.added, removed: counts.removed };
          })
          .slice(0, 80)
      : [];

  const chosen = files.find(x=>x.path===targetFile)?.path || (files[0]?.path || '');
  let diffText = '';
  if (chosen) {
    const fileEntry = files.find((f) => f.path === chosen);
    if (fileEntry?.status === '??') {
      const abs = path.join(root, chosen);
      try {
        if(!fs.lstatSync(abs).isFile()||fs.statSync(abs).size>2e6||path.relative(fs.realpathSync(root),fs.realpathSync(abs)).startsWith('..')) throw Error();
        const content = fs.readFileSync(abs, 'utf8').slice(0, 12000);
        if(content.includes('\0')) throw Error();
        diffText = content
          .split(/\r?\n/)
          .map((l) => `+ ${l}`)
          .join('\n');
        diffText = `--- /dev/null\n+++ b/${chosen}\n@@ 新增未跟踪文件 @@\n${diffText}`;
      } catch {
        diffText = '[二进制或不可读的新增文件]';
      }
    } else {
      const dfHead = runGit(root, ['diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--', chosen]);
      diffText = (dfHead.stdout || '').trim();
      if (!diffText) {
        const dfPlain = runGit(root, ['diff', '--no-ext-diff', '--no-textconv', '--', chosen]);
        diffText = (dfPlain.stdout || '').trim();
      }
      if (diffText.length > 24000) {
        diffText = `${diffText.slice(0, 24000)}\n...（Diff 过长，已截断显示）`;
      }
    }
  }

  return {
    is_git: true,
    files,
    selected_file: chosen,
    diff: diffText || (files.length ? '该文件暂无文本 Diff（可能是权限或二进制变更）' : '工作区干净，暂无未提交改动'),
    stat: (dfStat.stdout || '').trim(),
  };
}
