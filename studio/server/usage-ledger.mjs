import path from 'node:path';
import { append, lines, now } from '../../shared/io.mjs';

/**
 * 持久化模型与 API Token/费用消耗账本（仅记录元数据，不存对话正文或本地路径）。
 * 支持多 Agent 订阅额度面板与模型 API 消耗双视角聚合查询。
 */
export class UsageLedger {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'usage-ledger.jsonl');
  }

  record({
    threadId = '',
    connectionId = '',
    connectionName = '',
    kind = '',
    model = '',
    usage = null,
    pricing = null,
  } = {}) {
    const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
    const input = count(usage?.inputTokens);
    const output = count(usage?.outputTokens);
    const cached = Math.min(input, count(usage?.cachedInputTokens));
    const total = count(usage?.totalTokens ?? (input + output));
    if (!total) return null;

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
    append(this.file, entry);
    return entry;
  }

  summarize(range = 'week') {
    const all = lines(this.file);
    const nowMs = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const cutoffs = {
      today: startOfToday.getTime(),
      week: nowMs - 7 * 86400 * 1000,
      month: nowMs - 30 * 86400 * 1000,
      all: 0,
    };
    if (!Object.hasOwn(cutoffs, range)) range = 'week';
    const cutoff = cutoffs[range];

    const makeBucket = () => ({ calls: 0, input: 0, output: 0, cached: 0, total: 0, costs: {} });
    const addTo = (bucket, e) => {
      bucket.calls += 1;
      bucket.input += Number(e.input || 0);
      bucket.output += Number(e.output || 0);
      bucket.cached += Number(e.cached || 0);
      bucket.total += Number(e.total || 0);
      if (typeof e.cost === 'number' && Number.isFinite(e.cost) && e.currency) {
        // 展示时再取整，避免每次小额调用在累加前被舍去。
        if (/^[A-Z]{3,8}$/.test(e.currency)) bucket.costs[e.currency] = (bucket.costs[e.currency] || 0) + e.cost;
      }
    };

    const totals = {
      today: makeBucket(),
      week: makeBucket(),
      month: makeBucket(),
      all: makeBucket(),
    };
    const byConnection = new Map();
    const byModel = new Map();

    for (const e of all) {
      const ts = Number(e.ts || Date.parse(e.at || '')) || 0;
      addTo(totals.all, e);
      if (ts >= cutoffs.month) addTo(totals.month, e);
      if (ts >= cutoffs.week) addTo(totals.week, e);
      if (ts >= cutoffs.today) addTo(totals.today, e);
      if (ts < cutoff) continue;

      const cKey = e.connection_id || e.kind || 'unknown';
      if (!byConnection.has(cKey)) {
        byConnection.set(cKey, {
          connection_id: cKey,
          name: e.connection_name || cKey,
          kind: e.kind || '',
          ...makeBucket(),
        });
      }
      addTo(byConnection.get(cKey), e);

      const mKey = JSON.stringify([cKey, e.model || '默认模型']);
      if (!byModel.has(mKey)) {
        byModel.set(mKey, {
          connection_id: cKey,
          connection_name: e.connection_name || cKey,
          kind: e.kind || '',
          model: e.model || '默认模型',
          ...makeBucket(),
        });
      }
      addTo(byModel.get(mKey), e);
    }

    return {
      range,
      totals,
      byConnection: [...byConnection.values()].sort((a, b) => b.total - a.total),
      byModel: [...byModel.values()].sort((a, b) => b.total - a.total).slice(0, 30),
    };
  }
}

/**
 * 可选标准预付余额查询（仅对已知支持标准余额接口的 OpenAI 兼容服务尝试，如 DeepSeek /user/balance）。
 * 失败静默返回 null，绝不泄露密钥或阻断额度刷新。
 */
export function supportsBalance(connection) {
  try {
    const u = new URL(connection.url);
    return connection.kind === 'api' && u.origin === 'https://api.deepseek.com' && !u.username && !u.password;
  } catch { return false; }
}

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
    const data = await res.json();
    if (!data || !Array.isArray(data.balance_infos)) return null;
    return {
      available: Boolean(data.is_available),
      entries: data.balance_infos.map((b) => ({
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
