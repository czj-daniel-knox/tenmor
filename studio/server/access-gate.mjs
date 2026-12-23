import fs from 'node:fs';
import path from 'node:path';
import { capability, effectiveApproval } from '../../shared/policy.mjs';

/**
 * 规范化目录路径（优先解析 realpath 消除符号链接/盘符大小写差异，去除末尾分隔符）。
 */
export function normalizeDirKey(dir) {
  if (!dir || typeof dir !== 'string') return '';
  let resolved = path.resolve(dir);
  try {
    resolved = fs.realpathSync(resolved);
  } catch {}
  resolved = resolved.replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 判断两个已规范化目录路径是否存在相同或父子嵌套冲突。
 */
export function dirsOverlap(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const sep = process.platform === 'win32' ? '\\' : path.sep;
  const aPrefix = a.endsWith(sep) ? a : a + sep;
  const bPrefix = b.endsWith(sep) ? b : b + sep;
  return b.startsWith(aPrefix) || a.startsWith(bPrefix);
}

/**
 * 多目录项目写入仲裁锁：
 * 覆盖主目录 + 所有附加可写目录，同时识别相同目录、父子目录与符号链接别名，
 * 彻底杜绝 [A, shared] 与 [B, shared] 同时放行可写任务的并发写冲突。
 */
export class ResourceLockManager {
  constructor() {
    this.locks = new Map(); // threadId -> { threadId, title, dirs: string[], rawDirs: string[] }
  }

  writableDirsFor(thread) {
    if (!thread || thread.unassigned || thread.permission_mode !== 'workspace-write') return [];
    const list = Array.isArray(thread.workspaces) && thread.workspaces.length
      ? thread.workspaces
      : [thread.workspace].filter(Boolean);
    const seen = new Set();
    const result = [];
    for (const dir of list) {
      const key = normalizeDirKey(dir);
      if (key && !seen.has(key)) {
        seen.add(key);
        result.push({ key, raw: dir });
      }
    }
    return result;
  }

  findConflict(thread) {
    const wanted = this.writableDirsFor(thread);
    if (!wanted.length) return null;
    for (const [holderId, entry] of this.locks) {
      if (holderId === thread.thread_id) continue;
      for (const w of wanted) {
        for (const held of entry.dirs) {
          if (dirsOverlap(w.key, held)) {
            return {
              holderThreadId: holderId,
              holderTitle: entry.title || holderId,
              conflictDir: w.raw,
            };
          }
        }
      }
    }
    return null;
  }

  acquire(thread) {
    const wanted = this.writableDirsFor(thread);
    if (!wanted.length) return { locked: false, dirs: [] };
    const conflict = this.findConflict(thread);
    if (conflict) {
      const err = new Error(
        `另一会话「${conflict.holderTitle}」正在写入此项目目录（${path.basename(conflict.conflictDir)}），请等待完成，或切换为「只读」或「独立工作树」模式`,
      );
      err.status = 409;
      err.code = 'workspace_lock_conflict';
      err.meta = conflict;
      throw err;
    }
    const keys = wanted.map((w) => w.key);
    this.locks.set(thread.thread_id, {
      threadId: thread.thread_id,
      title: thread.title || thread.thread_id,
      dirs: keys,
      rawDirs: wanted.map((w) => w.raw),
    });
    return { locked: true, dirs: keys };
  }

  release(threadId) {
    if (threadId) this.locks.delete(threadId);
  }

  snapshot() {
    return [...this.locks.values()];
  }
}

/**
 * 统一执行与外发材料门禁（主会话、侧边追问、MCP、重试、审阅回派共用同一套判定逻辑）。
 */
export function evaluateExecutionGate({
  entry = 'main', // 'main' | 'side' | 'mcp' | 'review' | 'retry'
  member,
  connection,
  thread,
  config,
  permission = 'workspace-write',
  phase = 'direct',
  origin = '',
  hasAttachments = false,
  hasQuotes = false,
  includeContext = false,
  hasExcerpt = false,
  hasSideHistory = false,
  injectedContext = false,
} = {}) {
  const approval = effectiveApproval(member, thread, config);
  const access = capability(member, permission, connection, approval);
  const isApi = member?.kind === 'api';

  // 严格 API 外发材料确认门禁：所有入口（含侧边追问）共享同一安全规则
  const needMaterialConfirm = Boolean(
    isApi && (
      phase !== 'direct' ||
      entry === 'mcp' ||
      entry === 'review' ||
      entry === 'retry' ||
      origin === 'confirm' ||
      origin === 'retry' ||
      origin === 'review' ||
      Boolean(origin?.startsWith('mcp')) ||
      hasAttachments ||
      hasQuotes ||
      includeContext ||
      hasExcerpt ||
      hasSideHistory ||
      injectedContext
    ),
  );

  // 侧边追问的只读执行保障强度判定
  const hardReadOnly = isApi || ['codex', 'pi'].includes(member?.kind);
  const effectivePermission = entry === 'side'
    ? (hardReadOnly ? 'read-only' : 'workspace-write')
    : permission;

  return {
    allowed: entry === 'side' ? Boolean(connection && !connection.disabled) : access.allowed,
    note: access.note,
    approval,
    isApi,
    needMaterialConfirm,
    hardReadOnly,
    effectivePermission,
    readOnlyEnforced: effectivePermission === 'read-only' && hardReadOnly,
  };
}
