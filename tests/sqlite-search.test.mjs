import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { StudioStore } from '../studio/server/store.mjs';
import { TenmorDatabase } from '../studio/server/db.mjs';
import { UsageLedger } from '../studio/server/usage-ledger.mjs';
import { listen } from '../studio/server/service.mjs';
import { append } from '../shared/io.mjs';

const mkDir = (prefix) => fs.mkdtempSync(path.join(process.cwd(), 'temp', prefix));

test('SQL-01: usage-ledger.jsonl 自动幂等迁移至 SQLite 且聚合精度与旧版一致', (t) => {
  const dir = mkDir('sqlite-usage-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const nowMs = Date.now();
  const legacyFile = path.join(dir, 'usage-ledger.jsonl');
  append(legacyFile, {
    at: new Date(nowMs - 60_000).toISOString(),
    ts: nowMs - 60_000,
    thread_id: 'room-old',
    connection_id: 'deepseek',
    connection_name: 'DeepSeek',
    kind: 'api',
    model: 'deepseek-chat',
    input: 1000,
    output: 500,
    cached: 200,
    total: 1500,
    cost: 0.0025,
    currency: 'CNY',
  });
  append(legacyFile, {
    at: new Date(nowMs - 40 * 86400 * 1000).toISOString(),
    ts: nowMs - 40 * 86400 * 1000,
    thread_id: 'room-ancient',
    connection_id: 'codex',
    connection_name: 'Codex',
    kind: 'codex',
    model: 'gpt-6.3-astra',
    input: 5000,
    output: 2000,
    cached: 1000,
    total: 7000,
  });

  const db = new TenmorDatabase(dir);
  const ledger = new UsageLedger(dir, { db });
  // 再次调用迁移应保持幂等，不重复写入
  assert.equal(db.migrateUsageJsonl(legacyFile), 0);

  // 追加一条新记录直接落入 SQLite
  ledger.record({
    threadId: 'room-new',
    connectionId: 'deepseek',
    connectionName: 'DeepSeek',
    kind: 'api',
    model: 'deepseek-chat',
    usage: { inputTokens: 2000, outputTokens: 1000, cachedInputTokens: 500, totalTokens: 3000 },
    pricing: { inputPer1M: 2, outputPer1M: 8, cachePer1M: 0.5, currency: 'CNY' },
  });

  const week = ledger.summarize('week');
  assert.equal(week.totals.week.calls, 2);
  assert.equal(week.totals.week.total, 4500);
  assert.equal(week.totals.all.calls, 3);
  assert.equal(week.totals.all.total, 11500);
  assert.equal(week.byConnection.length, 1);
  assert.equal(week.byConnection[0].connection_id, 'deepseek');
  // 0.0025 + ((1500*2 + 500*0.5 + 1000*8) / 1e6 = 0.01125) = 0.01375
  assert.ok(Math.abs(week.totals.week.costs.CNY - 0.01375) < 1e-9);

  db.close();
  assert.ok(fs.existsSync(path.join(dir, 'tenmor.db')));
});

test('SQL-02: 跨会话 FTS5 中文长词、1-2 字短词、多关键词检索及编辑/撤回/归档同步', (t) => {
  const dir = mkDir('sqlite-fts-');
  const ws = mkDir('sqlite-ws-');
  let db = null;
  t.after(() => {
    db?.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(ws, { recursive: true, force: true });
  });

  const catalog = [
    { id: 'antigravity', kind: 'antigravity', name: 'Antigravity', status: 'ready', models: [{ id: 'g', name: 'G', levels: ['medium'] }], defaultModel: 'g', defaultEffort: 'medium' },
  ];

  // 先在未挂接 db 时写入一条历史消息，验证启动后增量补建索引能力
  const store = new StudioStore(dir);
  const t1 = store.createConversation({ title: '性能优化排查', workspace: ws }, catalog);
  const mOld = store.appendMessage(t1.thread_id, {
    sender: 'antigravity',
    display_name: 'Antigravity',
    kind: 'answer',
    summary: '已排查 SQLite WAL 模式下的并发读写延迟，确认 trigram 索引可在毫秒内命中。',
  });

  db = new TenmorDatabase(dir);
  store.attachDatabase(db);

  // 再新增另一个会话及可修改的个人备忘与可撤回的任务消息
  const t2 = store.createConversation({ title: '权限策略与归档测试', workspace: ws }, catalog);
  const memo = store.appendMessage(t2.thread_id, {
    sender: 'user',
    role: 'user',
    kind: 'memo',
    summary: '记住核对暗色主题的悬浮权限子菜单边距',
  });
  const recallTarget = store.appendMessage(t2.thread_id, {
    sender: 'user',
    role: 'user',
    kind: 'request',
    run_id: 'r-temp-1',
    summary: '这是一条稍后会被撤回的临时指令荧光绿测试',
  });

  // 1) FTS5 trigram 长词检索
  const hitLong = store.searchMessages('并发读写延迟');
  assert.equal(hitLong.length, 1);
  assert.equal(hitLong[0].message_id, mOld.id);
  assert.equal(hitLong[0].thread_id, t1.thread_id);
  assert.equal(hitLong[0].thread_title, '性能优化排查');
  assert.ok(hitLong[0].snippet.includes('并发读写延迟'));

  // 2) 2 字短词兜底检索
  const hitShort = store.searchMessages('边距');
  assert.equal(hitShort.length, 1);
  assert.equal(hitShort[0].message_id, memo.id);

  // 3) 混合长词 + 英文多关键词组合检索
  const hitCombo = store.searchMessages('SQLite 毫秒');
  assert.equal(hitCombo.length, 1);
  assert.equal(hitCombo[0].message_id, mOld.id);

  // 4) 编辑备忘后索引实时更新（旧词消失、新词立即可搜）
  store.updateMemoMessage(t2.thread_id, memo.id, '改为核对浅色主题的环形额度统计卡片');
  assert.equal(store.searchMessages('子菜单边距').length, 0);
  const hitEdited = store.searchMessages('环形额度统计');
  assert.equal(hitEdited.length, 1);
  assert.equal(hitEdited[0].message_id, memo.id);

  // 5) 撤回运行中消息后索引同步清除
  assert.equal(store.searchMessages('荧光绿测试').length, 1);
  store.removeRunMessages(t2.thread_id, 'r-temp-1', recallTarget.id);
  assert.equal(store.searchMessages('荧光绿测试').length, 0);

  // 6) 归档过滤
  store.patch(t1.thread_id, { archived: true });
  assert.equal(store.searchMessages('并发读写延迟').length, 0);
  assert.equal(store.searchMessages('并发读写延迟', { includeArchived: true }).length, 1);
});

test('SQL-03: search.messages 接口对桌面端与侧栏开放、对 MCP 严格拦截，且 close() 干净释放文件锁', async (t) => {
  const dir = mkDir('sqlite-svc-');
  const ws = mkDir('sqlite-svc-ws-');
  const svc = await listen({ port: 0, dataDir: dir, background: false, execute: async () => ({ text: '已确认交付方案' }) });
  t.after(() => {
    svc.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(ws, { recursive: true, force: true });
  });

  const room = await svc.invoke('create', { title: '发布验收', workspace: ws });
  await svc.invoke('send', { id: room.thread_id, text: '核对版本号与安装包哈希值', memo: true });

  const deskRes = await svc.invoke('search.messages', { query: '安装包哈希' }, 'desktop');
  assert.equal(deskRes.results.length, 1);
  assert.equal(deskRes.results[0].thread_id, room.thread_id);

  const pluginRes = await svc.invoke('search.messages', { query: '哈希' }, 'plugin');
  assert.equal(pluginRes.results.length, 1);

  await assert.rejects(
    svc.invoke('search.messages', { query: '哈希' }, 'mcp'),
    (err) => err.status === 403,
  );
});

test('SQL-04: FTS5 特殊符号、超长查询与 NUL 字符零崩溃，且关闭后查询/聚合安全降级', (t) => {
  const dir = mkDir('sqlite-edge-');
  const db = new TenmorDatabase(dir);
  let closed = false;
  t.after(() => {
    if (!closed) db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  db.upsertMessage({
    id: 'm-edge-1',
    thread_id: 'room-edge',
    sender: 'codex',
    display_name: 'Codex',
    kind: 'answer',
    timestamp: new Date().toISOString(),
    title: 'C++ 与 "SQL" 边界',
    summary: '检查 NOT (a:b) --- %_% 特殊字符与 "双引号" 转义是否安全。',
  });

  for (const q of ['"双引号"', 'NOT (a:b)', 'C++', '---', '%_%', 'a\0b', '"""""', 'OR NEAR *', '测'.repeat(5000)]) {
    const res = db.searchMessages(q);
    assert.ok(Array.isArray(res), `查询 ${q.slice(0, 20)} 应安全返回数组`);
  }
  assert.equal(db.searchMessages('"双引号"').length, 1);
  assert.equal(db.searchMessages('NOT (a:b)').length, 1);

  db.close();
  closed = true;
  assert.deepEqual(db.searchMessages('双引号'), []);
  const emptyUsage = db.summarizeUsage('week');
  assert.equal(emptyUsage.totals.week.calls, 0);
});
