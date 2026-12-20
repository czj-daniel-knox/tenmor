import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 统一防递归与协作室 MCP 屏蔽策略：覆盖 App Server、Codex CLI、resume、review 与后端仲裁

const KNOWN_COLLAB_MCP_NAMES = new Set(['agent-collab', 'tenmor', 'hub', 'agent-collab_hub', 'agent_collab']);
let cachedScan = { home: '', mtime: -1, at: 0, names: [] };

export function recursionDepth(env = process.env) {
  const n = Number(env?.TENMOR_RECURSION_DEPTH || 0);
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  return env?.TENMOR_MANAGED_WORKER === '1' ? 1 : 0;
}

export function isManagedWorker(env = process.env) {
  return env?.TENMOR_MANAGED_WORKER === '1' || recursionDepth(env) > 0;
}

export function managedWorkerEnv(baseEnv = process.env, { runId = '', taskId = '', memberId = '' } = {}) {
  const nextDepth = recursionDepth(baseEnv) + 1;
  return {
    ...baseEnv,
    TENMOR_MANAGED_WORKER: '1',
    TENMOR_RECURSION_DEPTH: String(nextDepth),
    ...(runId ? { TENMOR_PARENT_RUN: String(runId) } : {}),
    ...(taskId ? { TENMOR_PARENT_TASK: String(taskId) } : {}),
    ...(memberId ? { TENMOR_MEMBER_ID: String(memberId) } : {}),
  };
}

/**
 * 仅扫描 ~/.codex/config.toml 中真实已声明、且指向协作室/Tenmor MCP Server 的配置节名。
 * 不能为 config.toml 中不存在的别名生成 `mcp_servers.<name>.enabled=false`，
 * 否则 Codex 会将其视为缺少 command/url 的不完整表而报 `invalid transport`。
 */
export function collabMcpServerNames(codexHome = '') {
  const home = codexHome || process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const cfgPath = path.join(home, 'config.toml');
  const now = Date.now();
  let mtime = -1;
  try {
    if (fs.existsSync(cfgPath)) mtime = fs.statSync(cfgPath).mtimeMs;
  } catch {
    mtime = -1;
  }
  if (cachedScan.home === home && cachedScan.mtime === mtime && now - cachedScan.at < 30000) {
    return cachedScan.names;
  }

  const names = new Set();
  if (mtime >= 0) {
    try {
      const raw = fs.readFileSync(cfgPath, 'utf8');
      const sections = raw.split(/\r?\n(?=\[)/);
      for (const sec of sections) {
        const head = sec.match(/^\[mcp_servers\.([A-Za-z0-9_-]+|"[^"]+"|'[^']+')\]/);
        if (!head) continue;
        const name = head[1].replace(/^["']|["']$/g, '').trim();
        if (!name) continue;
        const lower = name.toLowerCase();
        if (
          KNOWN_COLLAB_MCP_NAMES.has(lower) ||
          /plugin[\\/]+server[\\/]+index\.mjs|agent[-_]?collab|tenmor/i.test(sec) ||
          /agent[-_]?collab|tenmor/i.test(name)
        ) {
          names.add(name);
        }
      }
    } catch {
      // 忽略配置文件解析异常，底层仍有 TENMOR_MANAGED_WORKER 环境变量防递归兜底
    }
  }

  const result = [...names];
  cachedScan = { home, mtime, at: now, names: result };
  return result;
}

export function codexMcpDisableConfig(codexHome = '') {
  const cfg = {};
  for (const name of collabMcpServerNames(codexHome)) {
    if (/^[A-Za-z0-9_-]+$/.test(name)) {
      cfg[`mcp_servers.${name}.enabled`] = false;
    }
  }
  return cfg;
}

export function codexMcpDisableCliArgs(codexHome = '') {
  const args = [];
  for (const name of collabMcpServerNames(codexHome)) {
    if (/^[A-Za-z0-9_-]+$/.test(name)) {
      args.push('-c', `mcp_servers.${name}.enabled=false`);
    }
  }
  return args;
}
