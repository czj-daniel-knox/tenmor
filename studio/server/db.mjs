// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { lines } from '../../shared/io.mjs';

const CURRENCY_RE = /^[A-Z]{3,8}$/;
const MAX_SEARCH_LIMIT = 80;

/**
 * 构造安全的 FTS5 trigram 查询表达式（仅对长度 >= 3 个字符的词项启用倒排检索）。
 * @param {string[]} longTerms
 */
function buildFtsQuery(longTerms) {
  return longTerms
    .map((term) => `"${term.replace(/"/g, '""')}"`)
    .join(' AND ');
}

/**
 * 从正文中截取以首次命中关键词为中心的上下文摘要。
 * @param {string} title
 * @param {string} summary
 * @param {string[]} terms
 * @param {number} [windowLen]
 */
function buildSnippet(title, summary, terms, windowLen = 136) {
  const source = String(summary || title || '').replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim();
  if (!source) return '';
  const lower = source.toLowerCase();
  let hitIdx = -1;
  let hitLen = 0;
  for (const term of terms) {
    const idx = lower.indexOf(term.toLowerCase());
    if (idx >= 0 && (hitIdx < 0 || idx < hitIdx)) {
      hitIdx = idx;
      hitLen = term.length;
    }
  }
  if (hitIdx < 0) {
    return source.length > windowLen ? `${source.slice(0, windowLen - 1)}…` : source;
  }
  const half = Math.max(24, Math.floor((windowLen - hitLen) / 2));
  const start = Math.max(0, hitIdx - half);
  const end = Math.min(source.length, start + windowLen);
  const actualStart = Math.max(0, end - windowLen);
  const prefix = actualStart > 0 ? '…' : '';
  const suffix = end < source.length ? '…' : '';
  return `${prefix}${source.slice(actualStart, end).trim()}${suffix}`;
}

/**
 * 创建空的消耗汇总桶。
 */
function makeUsageBucket() {
  return { calls: 0, input: 0, output: 0, cached: 0, total: 0, costs: /** @type {Record<string, number>} */ ({}) };
}

/**
 * 榫合 Tenmor 本地 SQLite 引擎（基于 Node 内置 node:sqlite，WAL 模式 + FTS5 trigram 中文全文检索）。
 * 仅在 Studio 守护进程与测试环境中使用，不依赖任何第三方原生编译包。
 */
export class TenmorDatabase {
  /**
   * @param {string} dataDir
   */
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'tenmor.db');
    this.closed = false;
    fs.mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(this.file);
    this._initSchema();
    this._stmtGetMeta = this.db.prepare('SELECT value FROM meta WHERE key = ?');
    this._stmtSetMeta = this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    this._stmtInsertUsage = this.db.prepare(`
      INSERT INTO usage_ledger (at, ts, thread_id, connection_id, connection_name, kind, model, input, output, cached, total, cost, currency)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this._stmtUpsertMsg = this.db.prepare(`
      INSERT INTO messages_index (id, thread_id, sender, role, display_name, kind, timestamp, run_id, title, summary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        thread_id = excluded.thread_id,
        sender = excluded.sender,
        role = excluded.role,
        display_name = excluded.display_name,
        kind = excluded.kind,
        timestamp = excluded.timestamp,
        run_id = excluded.run_id,
        title = excluded.title,
        summary = excluded.summary
    `);
    this._stmtDelFtsById = this.db.prepare('DELETE FROM messages_fts WHERE msg_id = ?');
    this._stmtInsertFts = this.db.prepare('INSERT INTO messages_fts (msg_id, thread_id, title, summary) VALUES (?, ?, ?, ?)');
    this._stmtDelMsgById = this.db.prepare('DELETE FROM messages_index WHERE id = ?');
    this._stmtDelThreadMsgs = this.db.prepare('DELETE FROM messages_index WHERE thread_id = ?');
    this._stmtDelThreadFts = this.db.prepare('DELETE FROM messages_fts WHERE thread_id = ?');
    this._stmtGetSync = this.db.prepare('SELECT mtime_ms, size FROM synced_threads WHERE thread_id = ?');
    this._stmtSetSync = this.db.prepare(`
      INSERT INTO synced_threads (thread_id, mtime_ms, size) VALUES (?, ?, ?)
      ON CONFLICT(thread_id) DO UPDATE SET mtime_ms = excluded.mtime_ms, size = excluded.size
    `);
  }

  _initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA temp_store = MEMORY;

      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS usage_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        ts INTEGER NOT NULL,
        thread_id TEXT NOT NULL DEFAULT '',
        connection_id TEXT NOT NULL DEFAULT '',
        connection_name TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        input INTEGER NOT NULL DEFAULT 0,
        output INTEGER NOT NULL DEFAULT 0,
        cached INTEGER NOT NULL DEFAULT 0,
        total INTEGER NOT NULL DEFAULT 0,
        cost REAL,
        currency TEXT NOT NULL DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS idx_usage_ledger_ts ON usage_ledger(ts DESC);
      CREATE INDEX IF NOT EXISTS idx_usage_ledger_conn ON usage_ledger(connection_id, ts DESC);

      CREATE TABLE IF NOT EXISTS messages_index (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        sender TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT '',
        display_name TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT '',
        timestamp TEXT NOT NULL DEFAULT '',
        run_id TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS idx_messages_thread_ts ON messages_index(thread_id, timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_messages_run ON messages_index(thread_id, run_id);

      CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        msg_id UNINDEXED,
        thread_id UNINDEXED,
        title,
        summary,
        tokenize = 'trigram'
      );

      CREATE TABLE IF NOT EXISTS synced_threads (
        thread_id TEXT PRIMARY KEY,
        mtime_ms INTEGER NOT NULL,
        size INTEGER NOT NULL
      );
    `);
  }

  /**
   * @param {string} key
   * @returns {string | null}
   */
  getMeta(key) {
    if (this.closed) return null;
    const row = /** @type {{ value?: string } | undefined} */ (this._stmtGetMeta.get(key));
    return row && typeof row.value === 'string' ? row.value : null;
  }

  /**
   * @param {string} key
   * @param {string} value
   */
  setMeta(key, value) {
    if (this.closed) return;
    this._stmtSetMeta.run(key, String(value));
  }

  /**
   * 在单个写事务中执行回调。
   * @template T
   * @param {() => T} fn
   * @returns {T}
   */
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  }

  /**
   * 幂等迁移历史 usage-ledger.jsonl 到 SQLite（保留旧文件不动）。
   * @param {string} jsonlPath
   */
  migrateUsageJsonl(jsonlPath) {
    if (this.closed || !jsonlPath) return 0;
    if (this.getMeta('usage_jsonl_migrated') === '1') return 0;
    if (!fs.existsSync(jsonlPath)) {
      this.setMeta('usage_jsonl_migrated', '1');
      return 0;
    }
    const entries = lines(jsonlPath, 0);
    let imported = 0;
    this.transaction(() => {
      for (const e of entries) {
        if (!e || typeof e !== 'object') continue;
        const ts = Number(e.ts || Date.parse(String(e.at || ''))) || 0;
        const total = Number(e.total || 0);
        if (!total) continue;
        const cost = typeof e.cost === 'number' && Number.isFinite(e.cost) ? e.cost : null;
        const currency = typeof e.currency === 'string' && CURRENCY_RE.test(e.currency) ? e.currency : '';
        this._stmtInsertUsage.run(
          String(e.at || new Date(ts || Date.now()).toISOString()),
          ts,
          String(e.thread_id || ''),
          String(e.connection_id || ''),
          String(e.connection_name || e.connection_id || e.kind || 'unknown'),
          String(e.kind || ''),
          String(e.model || ''),
          Number(e.input || 0),
          Number(e.output || 0),
          Number(e.cached || 0),
          total,
          cost,
          currency,
        );
        imported += 1;
      }
      this.setMeta('usage_jsonl_migrated', '1');
    });
    return imported;
  }

  /**
   * 写入一条 Token / 费用消耗记录。
   * @param {{ at: string, ts: number, thread_id: string, connection_id: string, connection_name: string, kind: string, model: string, input: number, output: number, cached: number, total: number, cost?: number, currency?: string }} entry
   */
  recordUsage(entry) {
    if (this.closed) return;
    const cost = typeof entry.cost === 'number' && Number.isFinite(entry.cost) ? entry.cost : null;
    const currency = typeof entry.currency === 'string' && CURRENCY_RE.test(entry.currency) ? entry.currency : '';
    this._stmtInsertUsage.run(
      entry.at,
      entry.ts,
      entry.thread_id,
      entry.connection_id,
      entry.connection_name,
      entry.kind,
      entry.model,
      entry.input,
      entry.output,
      entry.cached,
      entry.total,
      cost,
      currency,
    );
  }

  /**
   * 毫秒级 SQL 聚合消耗账本（返回结构与既有 UsageLedger.summarize 100% 一致）。
   * @param {string} [range]
   */
  summarizeUsage(range = 'week') {
    const nowMs = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    /** @type {Record<string, number>} */
    const cutoffs = {
      today: startOfToday.getTime(),
      week: nowMs - 7 * 86400 * 1000,
      month: nowMs - 30 * 86400 * 1000,
      all: 0,
    };
    const safeRange = Object.hasOwn(cutoffs, range) ? range : 'week';
    if (this.closed) {
      return {
        range: safeRange,
        totals: { today: makeUsageBucket(), week: makeUsageBucket(), month: makeUsageBucket(), all: makeUsageBucket() },
        byConnection: [],
        byModel: [],
      };
    }
    const cutoff = cutoffs[safeRange];

    /**
     * @param {number} sinceTs
     */
    const readTotal = (sinceTs) => {
      const bucket = makeUsageBucket();
      const row = /** @type {Record<string, number> | undefined} */ (this.db.prepare(`
        SELECT
          COUNT(*) AS calls,
          COALESCE(SUM(input), 0) AS input,
          COALESCE(SUM(output), 0) AS output,
          COALESCE(SUM(cached), 0) AS cached,
          COALESCE(SUM(total), 0) AS total
        FROM usage_ledger
        WHERE ts >= ?
      `).get(sinceTs));
      if (row) {
        bucket.calls = Number(row.calls || 0);
        bucket.input = Number(row.input || 0);
        bucket.output = Number(row.output || 0);
        bucket.cached = Number(row.cached || 0);
        bucket.total = Number(row.total || 0);
      }
      const costRows = /** @type {Array<{ currency: string, cost: number }>} */ (this.db.prepare(`
        SELECT currency, SUM(cost) AS cost
        FROM usage_ledger
        WHERE ts >= ? AND cost IS NOT NULL AND currency != ''
        GROUP BY currency
      `).all(sinceTs));
      for (const r of costRows) {
        if (CURRENCY_RE.test(r.currency) && typeof r.cost === 'number' && Number.isFinite(r.cost)) {
          bucket.costs[r.currency] = r.cost;
        }
      }
      return bucket;
    };

    const totals = {
      today: readTotal(cutoffs.today),
      week: readTotal(cutoffs.week),
      month: readTotal(cutoffs.month),
      all: readTotal(cutoffs.all),
    };

    const connRows = /** @type {Array<Record<string, any>>} */ (this.db.prepare(`
      SELECT
        CASE WHEN connection_id != '' THEN connection_id WHEN kind != '' THEN kind ELSE 'unknown' END AS c_key,
        MAX(CASE WHEN connection_name != '' THEN connection_name ELSE NULL END) AS name,
        MAX(kind) AS kind,
        COUNT(*) AS calls,
        COALESCE(SUM(input), 0) AS input,
        COALESCE(SUM(output), 0) AS output,
        COALESCE(SUM(cached), 0) AS cached,
        COALESCE(SUM(total), 0) AS total
      FROM usage_ledger
      WHERE ts >= ?
      GROUP BY c_key
      ORDER BY total DESC
    `).all(cutoff));

    const connCostRows = /** @type {Array<{ c_key: string, currency: string, cost: number }>} */ (this.db.prepare(`
      SELECT
        CASE WHEN connection_id != '' THEN connection_id WHEN kind != '' THEN kind ELSE 'unknown' END AS c_key,
        currency,
        SUM(cost) AS cost
      FROM usage_ledger
      WHERE ts >= ? AND cost IS NOT NULL AND currency != ''
      GROUP BY c_key, currency
    `).all(cutoff));

    /** @type {Map<string, Record<string, number>>} */
    const connCosts = new Map();
    for (const r of connCostRows) {
      if (!CURRENCY_RE.test(r.currency) || typeof r.cost !== 'number' || !Number.isFinite(r.cost)) continue;
      let map = connCosts.get(r.c_key);
      if (!map) { map = {}; connCosts.set(r.c_key, map); }
      map[r.currency] = r.cost;
    }

    const byConnection = connRows.map((r) => ({
      connection_id: String(r.c_key),
      name: String(r.name || r.c_key),
      kind: String(r.kind || ''),
      calls: Number(r.calls || 0),
      input: Number(r.input || 0),
      output: Number(r.output || 0),
      cached: Number(r.cached || 0),
      total: Number(r.total || 0),
      costs: connCosts.get(String(r.c_key)) || {},
    }));

    const modelRows = /** @type {Array<Record<string, any>>} */ (this.db.prepare(`
      SELECT
        CASE WHEN connection_id != '' THEN connection_id WHEN kind != '' THEN kind ELSE 'unknown' END AS c_key,
        CASE WHEN model != '' THEN model ELSE '默认模型' END AS m_key,
        MAX(CASE WHEN connection_name != '' THEN connection_name ELSE NULL END) AS connection_name,
        MAX(kind) AS kind,
        COUNT(*) AS calls,
        COALESCE(SUM(input), 0) AS input,
        COALESCE(SUM(output), 0) AS output,
        COALESCE(SUM(cached), 0) AS cached,
        COALESCE(SUM(total), 0) AS total
      FROM usage_ledger
      WHERE ts >= ?
      GROUP BY c_key, m_key
      ORDER BY total DESC
      LIMIT 30
    `).all(cutoff));

    const modelCostRows = /** @type {Array<{ c_key: string, m_key: string, currency: string, cost: number }>} */ (this.db.prepare(`
      SELECT
        CASE WHEN connection_id != '' THEN connection_id WHEN kind != '' THEN kind ELSE 'unknown' END AS c_key,
        CASE WHEN model != '' THEN model ELSE '默认模型' END AS m_key,
        currency,
        SUM(cost) AS cost
      FROM usage_ledger
      WHERE ts >= ? AND cost IS NOT NULL AND currency != ''
      GROUP BY c_key, m_key, currency
    `).all(cutoff));

    /** @type {Map<string, Record<string, number>>} */
    const modelCosts = new Map();
    for (const r of modelCostRows) {
      if (!CURRENCY_RE.test(r.currency) || typeof r.cost !== 'number' || !Number.isFinite(r.cost)) continue;
      const key = JSON.stringify([r.c_key, r.m_key]);
      let map = modelCosts.get(key);
      if (!map) { map = {}; modelCosts.set(key, map); }
      map[r.currency] = r.cost;
    }

    const byModel = modelRows.map((r) => {
      const key = JSON.stringify([r.c_key, r.m_key]);
      return {
        connection_id: String(r.c_key),
        connection_name: String(r.connection_name || r.c_key),
        kind: String(r.kind || ''),
        model: String(r.m_key),
        calls: Number(r.calls || 0),
        input: Number(r.input || 0),
        output: Number(r.output || 0),
        cached: Number(r.cached || 0),
        total: Number(r.total || 0),
        costs: modelCosts.get(key) || {},
      };
    });

    return {
      range: safeRange,
      totals,
      byConnection,
      byModel,
    };
  }

  /**
   * 将单条消息写入/更新到索引与 FTS5 虚拟表。
   * @param {Record<string, any>} record
   */
  upsertMessage(record) {
    if (this.closed || !record || !record.id || !record.thread_id) return;
    const id = String(record.id);
    const threadId = String(record.thread_id);
    const title = String(record.title || '');
    const summary = String(record.summary || '');
    this.transaction(() => {
      this._stmtUpsertMsg.run(
        id,
        threadId,
        String(record.sender || ''),
        String(record.role || ''),
        String(record.display_name || ''),
        String(record.kind || ''),
        String(record.timestamp || ''),
        String(record.run_id || ''),
        title,
        summary,
      );
      this._stmtDelFtsById.run(id);
      this._stmtInsertFts.run(id, threadId, title, summary);
    });
  }

  /**
   * 按消息 ID 批量删除索引记录（撤回/删除时同步清理）。
   * @param {Iterable<string>} ids
   */
  deleteMessages(ids) {
    if (this.closed) return;
    const list = [...ids].filter(Boolean).map(String);
    if (!list.length) return;
    this.transaction(() => {
      for (const id of list) {
        this._stmtDelMsgById.run(id);
        this._stmtDelFtsById.run(id);
      }
    });
  }

  /**
   * 记录会话消息文件的当前 stat，避免增量同步重复扫盘。
   * @param {string} threadId
   * @param {string} filePath
   */
  markThreadSynced(threadId, filePath) {
    if (this.closed) return;
    const stat = fs.statSync(filePath, { throwIfNoEntry: false });
    if (!stat) return;
    this._stmtSetSync.run(threadId, Math.floor(stat.mtimeMs), stat.size);
  }

  /**
   * 增量同步单个会话的 jsonl 消息文件到 SQLite + FTS5。
   * @param {string} threadId
   * @param {string} filePath
   */
  syncThreadFile(threadId, filePath) {
    if (this.closed) return false;
    const stat = fs.statSync(filePath, { throwIfNoEntry: false });
    if (!stat) return false;
    const mtime = Math.floor(stat.mtimeMs);
    const prev = /** @type {{ mtime_ms: number, size: number } | undefined} */ (this._stmtGetSync.get(threadId));
    if (prev && prev.mtime_ms === mtime && prev.size === stat.size) return false;
    const list = lines(filePath, 0);
    this.transaction(() => {
      this._stmtDelThreadMsgs.run(threadId);
      this._stmtDelThreadFts.run(threadId);
      for (const m of list) {
        if (!m || typeof m !== 'object' || !m.id) continue;
        const id = String(m.id);
        const title = String(m.title || '');
        const summary = String(m.summary || '');
        this._stmtUpsertMsg.run(
          id,
          threadId,
          String(m.sender || ''),
          String(m.role || ''),
          String(m.display_name || ''),
          String(m.kind || ''),
          String(m.timestamp || ''),
          String(m.run_id || ''),
          title,
          summary,
        );
        this._stmtInsertFts.run(id, threadId, title, summary);
      }
      this._stmtSetSync.run(threadId, mtime, stat.size);
    });
    return true;
  }

  /**
   * 增量扫描整个 messages 目录，自动补全历史未建索引或外部修改过的会话消息。
   * @param {string} messagesDir
   */
  syncMessagesDir(messagesDir) {
    if (this.closed || !messagesDir || !fs.existsSync(messagesDir)) return 0;
    let updated = 0;
    for (const name of fs.readdirSync(messagesDir)) {
      if (!name.endsWith('.jsonl')) continue;
      const threadId = name.slice(0, -6);
      if (!threadId) continue;
      if (this.syncThreadFile(threadId, path.join(messagesDir, name))) updated += 1;
    }
    return updated;
  }

  /**
   * 跨会话全文搜索消息内容（长词走 FTS5 trigram 倒排索引，1-2 字短词自动走 INSTR 兜底，完美支持中英文混合与多关键词）。
   * @param {string} query
   * @param {{ limit?: number, allowedThreadIds?: Set<string> | string[] | null, includeMemo?: boolean }} [options]
   */
  searchMessages(query, { limit = 30, allowedThreadIds = null, includeMemo = true } = {}) {
    if (this.closed) return [];
    const raw = String(query || '').replace(/\0/g, '').trim().slice(0, 200);
    if (!raw) return [];
    const terms = [...new Set(raw.split(/\s+/).map((s) => s.trim().slice(0, 64)).filter(Boolean))].slice(0, 6);
    if (!terms.length) return [];

    const safeLimit = Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.floor(Number(limit) || 30)));
    const allowedSet = allowedThreadIds
      ? new Set(Array.isArray(allowedThreadIds) ? allowedThreadIds : [...allowedThreadIds])
      : null;
    if (allowedSet && allowedSet.size === 0) return [];

    // trigram 按 Unicode 码点数要求 >= 3 才走 FTS5 倒排索引
    const longTerms = terms.filter((t) => [...t].length >= 3);
    const shortTerms = terms.filter((t) => [...t].length < 3);

    /** @type {string[]} */
    const where = [];
    /** @type {any[]} */
    const params = [];

    if (!includeMemo) {
      where.push("m.kind != 'memo'");
    }
    if (allowedSet && allowedSet.size <= 400) {
      const placeholders = [...allowedSet].map(() => '?').join(', ');
      where.push(`m.thread_id IN (${placeholders})`);
      params.push(...allowedSet);
    }

    const runFallbackScan = () => {
      const likeWhere = [...where];
      const likeParams = [...params];
      for (const term of terms) {
        likeWhere.push("(INSTR(LOWER(m.title), LOWER(?)) > 0 OR INSTR(LOWER(m.summary), LOWER(?)) > 0)");
        likeParams.push(term, term);
      }
      const sql = `
        SELECT m.id, m.thread_id, m.sender, m.display_name, m.kind, m.timestamp, m.title, m.summary
        FROM messages_index m
        WHERE ${likeWhere.join(' AND ')}
        ORDER BY m.timestamp DESC
        LIMIT ?
      `;
      return /** @type {Array<Record<string, any>>} */ (
        this.db.prepare(sql).all(...likeParams, allowedSet && allowedSet.size > 400 ? safeLimit * 3 : safeLimit)
      );
    };

    let rows = /** @type {Array<Record<string, any>>} */ ([]);
    if (longTerms.length > 0) {
      try {
        const ftsQuery = buildFtsQuery(longTerms);
        const ftsWhere = ['messages_fts MATCH ?', ...where];
        const ftsParams = [ftsQuery, ...params];
        for (const st of shortTerms) {
          ftsWhere.push("(INSTR(LOWER(m.title), LOWER(?)) > 0 OR INSTR(LOWER(m.summary), LOWER(?)) > 0)");
          ftsParams.push(st, st);
        }
        const sql = `
          SELECT m.id, m.thread_id, m.sender, m.display_name, m.kind, m.timestamp, m.title, m.summary
          FROM messages_fts
          JOIN messages_index m ON m.id = messages_fts.msg_id
          WHERE ${ftsWhere.join(' AND ')}
          ORDER BY m.timestamp DESC
          LIMIT ?
        `;
        rows = /** @type {Array<Record<string, any>>} */ (this.db.prepare(sql).all(...ftsParams, allowedSet && allowedSet.size > 400 ? safeLimit * 3 : safeLimit));
      } catch {
        rows = runFallbackScan();
      }
    } else {
      rows = runFallbackScan();
    }

    const filtered = allowedSet && allowedSet.size > 400
      ? rows.filter((r) => allowedSet.has(String(r.thread_id))).slice(0, safeLimit)
      : rows;

    return filtered.map((r) => ({
      message_id: String(r.id),
      thread_id: String(r.thread_id),
      sender: String(r.sender || ''),
      display_name: String(r.display_name || ''),
      kind: String(r.kind || ''),
      timestamp: String(r.timestamp || ''),
      title: String(r.title || ''),
      snippet: buildSnippet(String(r.title || ''), String(r.summary || ''), terms),
      terms,
    }));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.db.close();
    } catch {}
  }
}
