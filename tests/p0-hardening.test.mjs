import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ROOT, write, read } from '../shared/io.mjs';
import { StudioStore } from '../studio/server/store.mjs';
import { Scheduler } from '../studio/server/scheduler.mjs';
import { Materials } from '../adapters/api.mjs';
import { listen } from '../studio/server/service.mjs';
import { collabMcpServerNames, codexMcpDisableConfig, codexMcpDisableCliArgs, managedWorkerEnv, isManagedWorker } from '../adapters/mcp-guard.mjs';
import { buildCodexExecArgs, buildCodexReviewArgs } from '../plugin/server/runners.mjs';

const mkDir = (prefix) => fs.mkdtempSync(path.join(ROOT, 'temp', prefix));
const catalog = [
  { id: 'antigravity', kind: 'antigravity', name: 'Antigravity', builtin: true, status: 'ready', models: [{ id: 'm1', name: 'M1', levels: [] }], defaultModel: 'm1' },
  { id: 'codex', kind: 'codex', name: 'Codex', builtin: true, status: 'ready', models: [{ id: 'c1', name: 'C1', levels: [] }], defaultModel: 'c1' },
  { id: 'remote', kind: 'api', name: '外部顾问', status: 'ready', url: 'https://api.example.com/v1', models: [{ id: 'r1', name: 'R1', levels: [] }], defaultModel: 'r1' },
];

test('P0-01: MCP 防递归屏蔽仅覆盖 config.toml 中已声明的协作室别名/自定义名，并注入受管理子进程环境变量', () => {
  const fakeCodexHome = mkDir('codex-home-');
  fs.writeFileSync(
    path.join(fakeCodexHome, 'config.toml'),
    `[mcp_servers.agent-collab]\ncommand = "node"\nargs = ["D:/work/plugin/server/index.mjs"]\n\n[mcp_servers.my_custom_hub]\ncommand = "node"\nargs = ["D:/work/plugin/server/index.mjs", "--client=codex"]\n\n[mcp_servers.other_tool]\ncommand = "python"\nargs = ["other.py"]\n`,
    'utf8',
  );
  const names = collabMcpServerNames(fakeCodexHome);
  for (const expected of ['agent-collab', 'my_custom_hub']) {
    assert.ok(names.includes(expected), `应包含 ${expected}`);
  }
  assert.ok(!names.includes('other_tool'), '不应误禁无关的第三方 MCP');
  assert.ok(!names.includes('tenmor'), '不应为 config.toml 中未声明的别名生成无效覆盖，以免 Codex 报 invalid transport');

  const emptyCodexHome = mkDir('codex-home-empty-');
  assert.deepEqual(collabMcpServerNames(emptyCodexHome), []);
  assert.deepEqual(codexMcpDisableConfig(emptyCodexHome), {});
  assert.deepEqual(codexMcpDisableCliArgs(emptyCodexHome), []);

  const cfg = codexMcpDisableConfig(fakeCodexHome);
  assert.equal(cfg['mcp_servers.agent-collab.enabled'], false);
  assert.equal(cfg['mcp_servers.my_custom_hub.enabled'], false);
  assert.equal('mcp_servers.tenmor.enabled' in cfg, false);

  const cliArgs = buildCodexExecArgs({ prompt: 'hi', codexHome: fakeCodexHome });
  assert.ok(cliArgs.join(' ').includes('mcp_servers.agent-collab.enabled=false'));
  assert.ok(cliArgs.join(' ').includes('mcp_servers.my_custom_hub.enabled=false'));
  assert.ok(!cliArgs.join(' ').includes('mcp_servers.tenmor.enabled=false'));

  const reviewArgs = buildCodexReviewArgs({ prompt: 'check', codexHome: fakeCodexHome });
  assert.ok(reviewArgs.join(' ').includes('mcp_servers.agent-collab.enabled=false'));

  const childEnv = managedWorkerEnv({ PATH: 'x' }, { runId: 'r-1', taskId: 'job-1' });
  assert.equal(isManagedWorker(childEnv), true);
  assert.equal(childEnv.TENMOR_RECURSION_DEPTH, '1');
  assert.equal(managedWorkerEnv(childEnv).TENMOR_RECURSION_DEPTH, '2');
});

test('P0-02 & P0-07: 三类能力令牌强隔离（禁止伪造头提权）且旧 MCP 仲裁与 Studio 互斥', async (t) => {
  const dir = mkDir('p0-svc-');
  write(path.join(dir, 'connections.json'), catalog);
  const service = await listen({
    port: 0,
    dataDir: dir,
    background: false,
    execute: async () => ({ text: 'ok' }),
  });
  t.after(() => service.close());

  const post = async (bearer, action, payload = {}, extraHeaders = {}) => {
    const r = await fetch(`${service.url}/api/${action}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json', ...extraHeaders },
      body: JSON.stringify(payload),
    });
    return { status: r.status, body: await r.json() };
  };

  // mcpToken 即使伪造 X-Application: desktop 也不得提权
  const escalated = await post(service.mcpToken, 'bootstrap', {}, { 'X-Application': 'desktop' });
  assert.equal(escalated.status, 403);
  const mcpEvents = await fetch(`${service.url}/api/events`, { headers: { Authorization: `Bearer ${service.mcpToken}` } });
  assert.equal(mcpEvents.status, 403);

  // pluginToken 即使伪造 desktop 头也不能修改连接或系统配置
  const pluginEscalated = await post(service.pluginToken, 'config', { theme: 'dark' }, { 'X-Application': 'desktop' });
  assert.equal(pluginEscalated.status, 403);

  // 创建会话并测试 mcp.claim 与 Studio 的执行互斥
  const created = await post(service.token, 'create', { title: '仲裁测试' });
  assert.equal(created.status, 200);
  const id = created.body.thread_id;

  // 递归深度 > 0 直接拒绝派单
  const rec = await post(service.mcpToken, 'mcp.claim', { id, recursion_depth: 1 });
  assert.equal(rec.status, 403);

  // 正常占用后，重复占用与 Studio send 均受阻（或排队/拒绝）
  const claim = await post(service.mcpToken, 'mcp.claim', { id, title: '旧入口执行中' });
  assert.equal(claim.status, 200);
  assert.equal(service.scheduler.busy(id), true);
  const secondClaim = await post(service.mcpToken, 'mcp.claim', { id, title: '重复占用' });
  assert.equal(secondClaim.status, 409);

  // 释放后恢复空闲
  const rel = await post(service.mcpToken, 'mcp.release', { id, claim_id: claim.body.claim_id });
  assert.equal(rel.status, 200);
  assert.equal(service.scheduler.busy(id), false);
});

test('P0-03: 个人备忘 memo 严格隔离在 UI 视图内，不出现在模型安全投影和过滤消息中', () => {
  const dir = mkDir('p0-memo-');
  const store = new StudioStore(dir);
  const t = store.createConversation({ title: '隐私投影测试', workspace: dir }, catalog);
  store.appendMessage(t.thread_id, { sender: 'user', role: 'user', kind: 'request', summary: '公开问题' });
  store.appendMessage(t.thread_id, { sender: 'user', role: 'user', kind: 'memo', summary: '绝密个人备忘不要发给模型' });
  store.appendMessage(t.thread_id, { sender: 'codex', role: 'worker', kind: 'answer', summary: '公开回答' });

  assert.equal(store.getMessages(t.thread_id, { limit: 10 }).length, 3);
  const filtered = store.getMessages(t.thread_id, { limit: 10, includeMemo: false });
  assert.equal(filtered.length, 2);
  assert.ok(!filtered.some((m) => m.kind === 'memo'));

  const safe = store.getModelSafeSnapshot(t.thread_id);
  assert.ok(!JSON.stringify(safe).includes('绝密个人备忘不要发给模型'));
  assert.equal(safe.messages.length, 2);
});

test('P0-04: API 风险分级门禁——纯手写直连免弹窗且留审计快照；带附件或历史上下文必须确认', async () => {
  const dir = mkDir('p0-api-gate-');
  const store = new StudioStore(dir);
  const materials = new Materials(dir);
  const t = store.createConversation({ workspace: dir }, catalog);
  const id = t.thread_id;
  const apiMember = store.member(id, { action: 'add', connection_id: 'remote' }, catalog).participants.at(-1);
  const calls = [];
  const registry = { list: () => catalog, get: (cid) => catalog.find((c) => c.id === cid) };
  const s = new Scheduler({
    store,
    materials,
    registry,
    execute: async (ctx) => {
      calls.push({ text: ctx.text, materials: ctx.materials.length, history: ctx.approvedContext?.length || 0 });
      return { text: '审阅完成' };
    },
  });

  // 1) 纯手写直连：直接发送，记录脱敏审计快照
  const r1 = await s.send(id, { text: `@${apiMember.name} 仅润色这一句` });
  await s.settle(id);
  const run1 = s.getRun(id, r1.run_id);
  assert.equal(run1.status, 'completed');
  assert.equal(run1.tasks[0].audit?.mode, 'direct-text-only');
  assert.equal(calls.length, 1);

  // 2) 直接 @API 但携带附件：后端强制弹窗，拒绝则零外发
  const att = materials.put(id, { name: 'secret.txt', kind: 'text', text: '敏感文档' });
  const r2 = await s.send(id, { text: `@${apiMember.name} 帮我看附件`, attachments: [att.id] });
  for (let i = 0; i < 100 && s.runs(id)[0]?.status !== 'attention'; i++) await delay(10);
  const pending2 = s.runs(id)[0];
  assert.equal(pending2.status, 'attention');
  const task2 = s.detail(id, pending2.tasks[0].id);
  assert.equal(task2.request?.type, 'materials');
  s.answer(id, task2.id, { id: task2.request.id, allow: false });
  await s.settle(id);
  assert.equal(calls.length, 1, '拒绝材料确认后不得向 API 外发');

  // 3) 直接 @API 且带 includeContext：后端同样强制弹窗确认
  const r3 = await s.send(id, { text: `@${apiMember.name} 结合历史看`, includeContext: true });
  for (let i = 0; i < 100 && s.runs(id)[0]?.status !== 'attention'; i++) await delay(10);
  const pending3 = s.runs(id)[0];
  assert.equal(pending3.status, 'attention');
  const task3 = s.detail(id, pending3.tasks[0].id);
  assert.equal(task3.request?.type, 'materials');
  s.answer(id, task3.id, { id: task3.request.id, allow: true, text: '确认后的正文', attachments: [att.id], includeContext: true });
  await s.settle(id);
  const run3 = s.getRun(id, r3.run_id);
  assert.equal(run3.status, 'completed');
  assert.equal(run3.tasks[0].audit?.mode, 'confirmed');
  assert.equal(calls.length, 2);
});

test('P0-05: 启动写盘失败不遗留永久 busy，requests.json 未落盘预占经 recover 转为 unknown 禁止自动重发', async () => {
  const dir = mkDir('p0-recover-');
  const store = new StudioStore(dir);
  const materials = new Materials(dir);
  const t = store.createConversation({ workspace: dir }, catalog);
  const id = t.thread_id;
  const registry = { list: () => catalog, get: (cid) => catalog.find((c) => c.id === cid) };
  const s = new Scheduler({ store, materials, registry, execute: async () => ({ text: 'ok' }) });

  // 模拟 start() 内部写盘失败
  const origSave = s.save.bind(s);
  s.save = () => { throw new Error('模拟磁盘满'); };
  await assert.rejects(() => s.send(id, { text: '@Codex 测试失败清理' }), /模拟磁盘满/);
  assert.equal(s.busy(id), false, '异常退出后不得遗留永久 busy');
  s.save = origSave;

  // 模拟进程崩溃在 requests.json 预占写入后
  const reqFile = path.join(s.dir(id), 'requests.json');
  write(reqFile, [{ key: 'req-crash-1', signature: 'sig-1', status: 'sending', pid: 999999 }]);
  s.recover();
  const recovered = read(reqFile, []);
  assert.equal(recovered[0].status, 'unknown');
  assert.match(recovered[0].error, /中断|未知/);
});
