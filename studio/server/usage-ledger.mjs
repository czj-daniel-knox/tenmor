// @ts-check
import path from 'node:path';
import { now } from '../../shared/io.mjs';
import { TenmorDatabase } from './db.mjs';

/**
 * 持久化模型与 API Token/费用消耗账本（仅记录元数据，不存对话正文或本地路径）。
 * 底层由零依赖原生 node:sqlite（WAL 模式）驱动，首次启动自动幂等迁移既有 usage-ledger.jsonl。
 */
export class UsageLedger {
  /**
   * @param {string} dataDir
   * @param {{ db?: TenmorDatabase | null }} [options]
   */
  constructor(dataDir, { db = null } = {}) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'usage-ledger.jsonl');
    this._sharedDb = db || null;
    if (this._sharedDb) {
      this._sharedDb.migrateUsageJsonl(this.file);
    }
  }

  /**
   * 执行需要数据库句柄的操作：若复用守护进程常驻连接则零开销；若独立实例化则按次安全启闭避免 Windows 文件锁。
   * @template T
   * @param {(db: TenmorDatabase) => T} fn
   * @returns {T}
   */
  _withDb(fn) {
    if (this._sharedDb && !this._sharedDb.closed) {
      return fn(this._sharedDb);
    }
    const localDb = new TenmorDatabase(this.dataDir);
    try {
      localDb.migrateUsageJsonl(this.file);
      return fn(localDb);
    } finally {
      localDb.close();
    }
  }

  /**
   * @param {{
   *   threadId?: string,
   *   connectionId?: string,
   *   connectionName?: string,
   *   kind?: string,
   *   model?: string,
   *   usage?: { inputTokens?: number, outputTokens?: number, cachedInputTokens?: number, totalTokens?: number } | null,
   *   pricing?: { inputPer1M?: number, outputPer1M?: number, cachePer1M?: number, currency?: string } | null
   * }} [input]
   */
  record({
    threadId = '',
    connectionId = '',
    connectionName = '',
    kind = '',
    model = '',
    usage = null,
    pricing = null,
  } = {}) {
    /** @param {unknown} n */
    const count = (n) => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : 0);
    const input = count(usage?.inputTokens);
    const output = count(usage?.outputTokens);
    const cached = Math.min(input, count(usage?.cachedInputTokens));
    const total = count(usage?.totalTokens ?? (input + output));
    if (!total) return null;

    /** @type {number | null} */
    let cost = null;
    let currency = '';
    if (pricing && typeof pricing === 'object') {
      const inRate = Number(pricing.inputPer1M || 0);
      const outRate = Number(pricing.outputPer1M || 0);
      const cacheRate = Number(pricing.cachePer1M ?? inRate);
      if (inRate > 0 || outRate > 0) {
        const uncachedIn = Math.max(0, input - cached);
        cost = (uncachedIn * inRate + cached * cacheRate + output * outRate) / 1_000_000;
        currency = String(pricing.currency || 'USD').toUpperCase();
      }
    }

    const entry = {
      at: now(),
      ts: Date.now(),
      thread_id: String(threadId || ''),
      connection_id: String(connectionId || ''),
      connection_name: String(connectionName || connectionId || kind || 'unknown'),
      kind: String(kind || ''),
      model: String(model || ''),
      input,
      output,
      cached,
      total,
      ...(cost !== null ? { cost, currency } : {}),
    };
    this._withDb((db) => db.recordUsage(entry));
    return entry;
  }

  /**
   * @param {string} [range]
   */
  summarize(range = 'week') {
    return this._withDb((db) => db.summarizeUsage(range));
  }
}

/**
 * 可选标准预付余额查询（仅对已知支持标准余额接口的 OpenAI 兼容服务尝试，如 DeepSeek /user/balance）。
 * 失败静默返回 null，绝不泄露密钥或阻断额度刷新。
 * @param {{ kind?: string, url?: string }} connection
 */
export function supportsBalance(connection) {
  try {
    const u = new URL(String(connection.url || ''));
    return connection.kind === 'api' && u.origin === 'https://api.deepseek.com' && !u.username && !u.password;
  } catch { return false; }
}

/**
 * @param {{ kind?: string, url?: string }} connection
 * @param {string} apiKey
 */
export async function probeApiPrepaidBalance(connection, apiKey) {
  if (!apiKey || !supportsBalance(connection)) return null;
  const balanceUrl = 'https://api.deepseek.com/user/balance';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  timer.unref?.();
  try {
    const res = await fetch(balanceUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      signal: ctrl.signal,
      redirect: 'error',
    });
    if (!res.ok) { await res.body?.cancel(); return null; }
    const data = /** @type {any} */ (await res.json());
    if (!data || !Array.isArray(data.balance_infos)) return null;
    return {
      available: Boolean(data.is_available),
      entries: data.balance_infos.map((/** @type {any} */ b) => ({
        currency: String(b.currency || 'CNY'),
        total: Number(b.total_balance || 0),
        granted: Number(b.granted_balance || 0),
        toppedUp: Number(b.topped_up_balance || 0),
      })),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
