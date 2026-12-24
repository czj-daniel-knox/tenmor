import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { listen } from '../studio/server/service.mjs';
import { Registry } from '../adapters/connections.mjs';
import { StudioStore } from '../studio/server/store.mjs';
import { parseAntigravityUsageStdout } from '../adapters/local.mjs';
import { buildEvidence } from '../studio/server/journal.mjs';
import { LocalToolsStore } from '../studio/server/local-tools.mjs';
import { write } from '../shared/io.mjs';

const mkDir = (prefix) => fs.mkdtempSync(path.resolve(import.meta.dirname, '../temp/', prefix));

async function bootService(t, execute) {
  const dataDir = mkDir('hub31-data-');
  write(path.join(dataDir, 'connections.json'), [
    { id: 'antigravity', kind: 'antigravity', name: 'Antigravity', builtin: true, status: 'ready', models: [{ id: 'g-pro', name: 'Gemini Pro', levels: ['medium'] }], defaultModel: 'g-pro', defaultEffort: 'medium' },
    { id: 'codex', kind: 'codex', name: 'Codex', builtin: true, status: 'ready', models: [{ id: 'gpt-6', name: 'GPT-6', levels: ['high'] }], defaultModel: 'gpt-6', defaultEffort: 'high' },
    { id: 'api-1', kind: 'api', name: 'DeepSeek', status: 'ready', url: 'https://api.deepseek.com/v1', hasKey: true, pricing: { inputPer1M: 2, outputPer1M: 8, currency: 'CNY' }, models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat', levels: [] }], defaultModel: 'deepseek-chat', defaultEffort: '' },
  ]);
  const store = new StudioStore(dataDir);
  const registry = new Registry(store);
  const svc = await listen({ port: 0, dataDir, registry, background: false, execute });
  t.after(() => svc.close());
  return { svc, dataDir };
}

test('HUB-01: 多目录写锁拦截共享附加目录与父子嵌套目录并发写入', async (t) => {
  const rootA = mkDir('hub-lock-a-');
  const rootB = mkDir('hub-lock-b-');
  const shared = mkDir('hub-lock-shared-');
  const childOfA = path.join(rootA, 'sub');
  fs.mkdirSync(childOfA, { recursive: true });

  let releaseFirst;
  const firstStarted = new Promise((res) => { releaseFirst = res; });
  let finishFirst;
  const gateFirst = new Promise((res) => { finishFirst = res; });

  const { svc } = await bootService(t, async (ctx) => {
    if (ctx.text.includes('任务1')) {
      releaseFirst();
      await gateFirst;
    }
    return { text: '完成', usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 } };
  });

  const t1 = await svc.invoke('create', { title: '会话A', workspace: rootA, workspaces: [rootA, shared] });
  const t2 = await svc.invoke('create', { title: '会话B', workspace: rootB, workspaces: [rootB, shared] });
  const t3 = await svc.invoke('create', { title: '会话子目录', workspace: childOfA });

  await svc.invoke('send', { id: t1.thread_id, text: '任务1' });
  await firstStarted;

  await assert.rejects(
    svc.invoke('send', { id: t2.thread_id, text: '并发改共享目录' }),
    /正在写入此项目/,
  );
  await assert.rejects(
    svc.invoke('send', { id: t3.thread_id, text: '并发改子目录' }),
    /正在写入此项目/,
  );

  finishFirst();
  await svc.scheduler.settle(t1.thread_id);

  // 释放后 t2 可正常启动
  const ack2 = await svc.invoke('send', { id: t2.thread_id, text: '顺序写入' });
  assert.equal(ack2.status, 'running');
  await svc.scheduler.settle(t2.thread_id);
});

test('HUB-02: 三段式交付验收根治独立 verify 失败误报，支持人工签收与产物变更失效', async (t) => {
  const evFailedVerify = buildEvidence({
    id: 'r-test',
    status: 'completed',
    tasks: [
      { id: 't1', phase: 'work', name: 'Codex', title: '写接口', status: 'completed', files: ['a.js'], metrics: { commandsRun: 1, commandsFailed: 0 } },
      { id: 't2', phase: 'verify', name: 'Antigravity', title: '独立终审', status: 'completed', files: [], metrics: { commandsRun: 1, commandsFailed: 1 } },
    ],
  });
  assert.equal(evFailedVerify.verified, false);
  assert.equal(evFailedVerify.verification_state, 'failed');
  assert.equal(evFailedVerify.verify_commands_failed, 1);

  const proj = mkDir('hub-signoff-');
  fs.writeFileSync(path.join(proj, 'report.md'), '# 初稿\n', 'utf8');
  const { svc } = await bootService(t, async () => ({ text: '已起草报告', files: ['report.md'], usage: { inputTokens: 200, outputTokens: 100, totalTokens: 300 } }));
  const room = await svc.invoke('create', { title: '报告写作', workspace: proj });
  await svc.invoke('send', { id: room.thread_id, text: '起草报告' });
  await svc.scheduler.settle(room.thread_id);
  const runId = svc.scheduler.runs(room.thread_id)[0].id;

  // 人工确认验收通过
  const approved = await svc.invoke('run.signoff', { id: room.thread_id, run_id: runId, status: 'approved', note: '排版满意' });
  assert.equal(approved.evidence.verification_state, 'passed');
  assert.equal(approved.evidence.human_signoff.status, 'approved');

  // 外部改写报告文件后触发刷新，自动产生新版本并将旧验收标为 stale
  const targetFile = path.join(proj, 'report.md');
  fs.writeFileSync(targetFile, '# 外部润色后的第二版\n', 'utf8');
  const past = new Date(Date.now() - 2000);
  fs.utimesSync(targetFile, past, past);
  const refreshed = await svc.invoke('artifacts.refresh', { id: room.thread_id });
  assert.equal(refreshed.changed.length, 1);
  assert.equal(refreshed.changed[0].versions.length, 2);
  assert.equal(svc.scheduler.runs(room.thread_id)[0].evidence.verification_state, 'stale');
  assert.equal(svc.scheduler.runs(room.thread_id)[0].evidence.verified, false);
});

test('HUB-03: 侧边追问发往 API 统一经过材料确认门禁，并同步记入 UsageLedger 账本', async (t) => {
  const proj = mkDir('hub-gate-');
  const { svc } = await bootService(t, async () => ({
    text: 'API 审阅回复',
    usage: { inputTokens: 1000, outputTokens: 500, cachedInputTokens: 200, totalTokens: 1500 },
  }));
  const room = await svc.invoke('create', { title: 'API 门禁测试', workspace: proj });
  const updated = await svc.invoke('member', { id: room.thread_id, action: 'add', connection_id: 'api-1' });
  const apiMember = updated.participants.find((p) => p.kind === 'api');

  // 携带原文摘录且未确认时必须被 409 拦截
  await assert.rejects(
    svc.invoke('side.ask', {
      id: room.thread_id,
      member_id: apiMember.id,
      text: '这段怎么改更好？',
      selection: { message_id: 'm1', author: 'Codex', excerpt: '机密业务片段' },
    }),
    (err) => err.status === 409 && err.code === 'confirm_required',
  );

  // 用户显式确认后放行，并记录消耗与估算费用
  const okRes = await svc.invoke('side.ask', {
    id: room.thread_id,
    member_id: apiMember.id,
    text: '这段怎么改更好？',
    selection: { message_id: 'm1', author: 'Codex', excerpt: '机密业务片段' },
    confirm_external: true,
  });
  assert.equal(okRes.items.length, 2);
  const ledger = await svc.invoke('usage.ledger', { range: 'today' });
  assert.equal(ledger.totals.today.calls, 1);
  assert.equal(ledger.totals.today.total, 1500);
  assert.ok(ledger.totals.today.costs.CNY > 0);
});

test('HUB-04: Antigravity 官方 usage JSON envelope 解析与轮次熔断', () => {
  const sample = [
    'I1223 19:00:00 some cli noise',
    JSON.stringify({
      status: 'SUCCESS',
      command: {
        name: 'usage',
        data: {
          groups: [
            {
              name: 'Gemini',
              buckets: [
                { id: 'gem-5h', name: '5h', window: '5h', remaining_fraction: 0.72, reset_time: '2026-12-23T16:00:00Z' },
                { id: 'gem-wk', name: 'Weekly', window: 'weekly', remaining_fraction: 0.4, reset_time: '2026-12-30T00:00:00Z' },
                { id: 'gem-off', name: 'Disabled', window: '5h', remaining_fraction: 1, disabled: true },
              ],
            },
          ],
        },
      },
    }),
  ].join('\n');
  const parsed = parseAntigravityUsageStdout(sample);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.spentTurn, false);
  assert.equal(parsed.buckets.length, 2);
  assert.equal(parsed.buckets[0].used, 28);
  assert.equal(parsed.buckets[0].minutes, 300);
  assert.equal(parsed.buckets[1].used, 60);
  assert.equal(parsed.buckets[1].minutes, 10080);

  const billed = parseAntigravityUsageStdout(JSON.stringify({ status: 'SUCCESS', num_turns: 1, conversation_id: 'c1' }));
  assert.equal(billed.spentTurn, true);
});

test('HUB-05: 产物托管快照回滚、多模态批注锚点、素材清单、HTTP Range 媒体流与本地工具规则', async (t) => {
  const proj = mkDir('hub-art-');
  const mdFile = path.join(proj, 'notes.md');
  const audioFile = path.join(proj, 'voice.mp3');
  fs.writeFileSync(mdFile, 'version one', 'utf8');
  fs.writeFileSync(audioFile, Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'));

  const { svc } = await bootService(t, async (ctx) => ({ text: '收到：' + ctx.text.slice(0, 60) }));
  const room = await svc.invoke('create', { title: '视频制作', workspace: proj });

  // 1. 登记并更新托管快照，然后回滚 v1
  const r1 = await svc.invoke('artifacts.register', { id: room.thread_id, relative: 'notes.md', snapshot: true });
  fs.writeFileSync(mdFile, 'version two', 'utf8');
  const r2 = await svc.invoke('artifacts.register', { id: room.thread_id, relative: 'notes.md', snapshot: true });
  assert.equal(r2.artifact.versions.length, 2);
  await svc.invoke('artifacts.restore', { id: room.thread_id, artifact_id: r1.artifact.id, version_id: r1.artifact.versions[0].version_id });
  assert.equal(fs.readFileSync(mdFile, 'utf8'), 'version one');

  // 2. HTTP Range 206 媒体流读取（单资源短期凭证，无需主 Bearer Token）
  const prev = await svc.invoke('artifacts.preview', { id: room.thread_id, relative: 'voice.mp3' });
  assert.equal(prev.mode, 'media');
  assert.equal(prev.kind, 'audio');
  const rangeRes = await fetch(svc.url + prev.mediaUrl, { headers: { Range: 'bytes=10-19' } });
  assert.equal(rangeRes.status, 206);
  assert.equal(await rangeRes.text(), 'ABCDEFGHIJ');
  const badRange = await fetch(svc.url + prev.mediaUrl, { headers: { Range: 'bytes=999-1000' } });
  assert.equal(badRange.status, 416);

  // 3. 音视频时间段批注与素材清单
  const ann = await svc.invoke('review.add', {
    id: room.thread_id,
    file: 'voice.mp3',
    artifact_id: prev.artifact.id,
    version_id: prev.artifact.current_version_id,
    anchor: { type: 'time-range', start_sec: 12, end_sec: 18 },
    comment: '语速偏快，请重录',
  });
  assert.equal(ann.anchor.type, 'time-range');
  const sent = await svc.invoke('review.send', { id: room.thread_id, annotation_ids: [ann.id] });
  assert.equal(sent.sent_count, 1);
  await svc.scheduler.settle(room.thread_id);

  await svc.invoke('manifest.save', {
    id: room.thread_id,
    items: [
      { artifact_id: r1.artifact.id, version_id: r1.artifact.versions[0].version_id, version_no: 1, name: 'notes.md', relative: 'notes.md', kind: 'markdown', role: '口播脚本' },
      { artifact_id: prev.artifact.id, version_id: prev.artifact.current_version_id, version_no: 1, name: 'voice.mp3', relative: 'voice.mp3', kind: 'audio', role: '配音轨' },
    ],
    note: '按顺序合成',
  });
  const mAck = await svc.invoke('manifest.send', { id: room.thread_id });
  assert.equal(mAck.status, 'running');
  await svc.scheduler.settle(room.thread_id);

  // 4. 本地工具默认规则（.md/.tex -> vscode, .docx -> word）与安全拦截 Shell
  const toolsStore = new LocalToolsStore(mkDir('hub-tools-'));
  const cfg = toolsStore.getConfig();
  assert.equal(cfg.rules.find((r) => r.id === 'markdown_tex').preferredAppId, 'vscode');
  assert.equal(cfg.rules.find((r) => r.id === 'word').preferredAppId, 'word');
  assert.throws(() => toolsStore.saveConfig({ addApp: { name: 'bad', executable: 'C:\\Windows\\System32\\cmd.exe' } }), /Shell/);

  // 5. 协作剧本（含内置剧本删除、编辑覆写与恢复默认）与长日志游标分页
  const pbs = await svc.invoke('playbooks.list');
  assert.ok(pbs.length >= 4);
  const rendered = await svc.invoke('playbooks.render', { playbook_id: 'builtin-media-video', topic: '产品发布短片' });
  assert.match(rendered.text, /产品发布短片/);
  // 内置剧本允许删除与一键恢复
  const afterDel = await svc.invoke('playbooks.remove', { playbook_id: 'builtin-media-video' });
  assert.equal(afterDel.items.some((x) => x.id === 'builtin-media-video'), false);
  const afterEdit = await svc.invoke('playbooks.save', {
    id: 'builtin-doc-polish',
    name: '定制文档汇报',
    category: 'document',
    description: '已覆写内置剧本',
    steps: [{ title: '撰写正文', role: '主控', instruction: '完成汇报初稿', expected_artifact: 'report.md', verify_mode: 'human' }],
  });
  assert.equal(afterEdit.modified, true);
  const afterRestore = await svc.invoke('playbooks.restore');
  assert.equal(afterRestore.items.some((x) => x.id === 'builtin-media-video'), true);
  assert.equal(afterRestore.items.find((x) => x.id === 'builtin-doc-polish')?.name, '专业文档起草与精修');

  const firstRun = svc.scheduler.runs(room.thread_id)[0];
  const taskId = firstRun.tasks[0].id;
  const fullRun = svc.scheduler.getRun(room.thread_id, firstRun.id);
  const taskObj = fullRun.tasks.find((x) => x.id === taskId);
  for (let i = 0; i < 60; i += 1) svc.scheduler.event(fullRun, taskObj, { kind: 'info', title: `evt-${i}` });
  const page1 = await svc.invoke('detail', { id: room.thread_id, task_id: taskId, limit: 25 });
  assert.equal(page1.events.length, 25);
  assert.equal(page1.events_has_more, true);
  const page2 = await svc.invoke('detail', { id: room.thread_id, task_id: taskId, limit: 25, before: page1.events_next_before });
  assert.equal(page2.events.length, 25);
  assert.notEqual(page1.events[0].id, page2.events.at(-1).id);
});

test('HUB-06: 额度支持多行数组、异常桶和后置轮次熔断', () => {
  const out = JSON.stringify([null, { disabled: true, usedPercent: 1 }, { remainingPercent: 60 }], null, 2);
  assert.deepEqual(parseAntigravityUsageStdout(out).buckets.map(x => x.used), [40]);
  assert.equal(parseAntigravityUsageStdout('{"limits":[]}\n{"num_turns":1}').spentTurn, true);
  assert.equal(parseAntigravityUsageStdout('{"limits":[null]}').buckets.length, 0);
});

test('HUB-07: 侧问强制只读，显式移除摘录后不再注入，禁止 MCP 打开器', async t => {
  const calls = [];
  const { svc } = await bootService(t, async ctx => { calls.push(ctx); return { text: '好' }; });
  const room = await svc.invoke('create', { workspace: mkDir('hub-side-') });
  const id = room.thread_id;
  const ask = (kind, selection) => svc.invoke('side.ask', { id, member_id: room.participants.find(p => p.kind === kind).id, text: '提问', selection });
  await assert.rejects(ask('antigravity'), { status: 403 });
  await ask('codex', { excerpt: '已删除摘录' });
  await ask('codex', null);
  assert.doesNotMatch(calls.at(-1).text, /已删除摘录/);
  await assert.rejects(svc.invoke('tools.open', { id }, 'mcp'), { status: 403 });
});

test('HUB-08: 初始化失败释放写锁，旧请求回调不能重新挂起已结束的任务', async t => {
  let last;
  const { svc } = await bootService(t, async ctx => { last = ctx; return { text: '完成' }; });
  const { thread_id: id } = await svc.invoke('create', { workspace: mkDir('hub-init-') });
  const s = svc.scheduler;
  const stub = t.mock.method(s.store, 'getContext', () => { throw new Error('模拟读取失败'); });
  await assert.rejects(s.send(id, { text: '启动' }), /模拟读取失败/);
  stub.mock.restore();
  assert.equal(s.resourceLocks.snapshot().length, 0);
  const ack = await s.send(id, { text: '再次启动' });
  await s.settle(id);
  assert.equal(await last.ask({ type: 'permission', title: '迟到' }), false);
  assert.equal(s.getRun(id, ack.run_id).status, 'completed');
});

test('HUB-09: 无依据不能通过，独立终审异常、合并终审命令失败均阻止签收误报', () => {
  const task = { id: 'work', phase: 'work', status: 'completed' };
  const evidence = (...tasks) => buildEvidence({ status: 'completed', tasks });
  assert.equal(evidence(task).verified, false);
  const metric = { commandsRun: 1, commandsFailed: 0 };
  const failed = evidence({ ...task, metrics: metric }, { phase: 'verify', status: 'failed' });
  assert.equal(failed.verification_state, 'failed');
  assert.equal(evidence({ ...task, integratedReview: true, metrics: { ...metric, commandsFailed: 1 } }).review_state, 'failed');
  assert.equal(evidence({ ...task, phase: 'verify', metrics: metric }).verify_commands_run, 1);
});

test('HUB-10: 媒体后缀、空文件、HEAD、过期和同名替换', async t => {
  const { svc } = await bootService(t);
  const dir = mkDir('hub-range-'), file = path.join(dir, 'clip.mp3');
  fs.writeFileSync(file, 'abcdefghij');
  const grant = svc.media.issueGrant(file);
  const get = (range, method = 'GET') => fetch(svc.url + grant.url, { method, headers: { Range: range } });
  const tail = await get('bytes=-3');
  assert.equal(tail.headers.get('content-range'), 'bytes 7-9/10');
  assert.equal(await tail.text(), 'hij');
  assert.match(tail.headers.get('content-security-policy'), /sandbox/);
  assert.equal(tail.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await get('bytes=-0')).status, 416);
  assert.equal((await get('bytes=7-3')).status, 416);
  assert.equal(await (await get('bytes=-50')).text(), 'abcdefghij');
  assert.equal((await get('bytes=2-', 'HEAD')).headers.get('content-length'), '8');
  fs.renameSync(file, file + '.old');
  fs.writeFileSync(file, '');
  assert.equal((await get('bytes=0-')).status, 404);
  const empty = svc.media.issueGrant(file);
  assert.equal((await fetch(svc.url + empty.url, { headers: { range: 'bytes=0-' } })).status, 416);
  svc.media.grants.get(empty.grant).expiresAt = 0;
  assert.equal((await fetch(svc.url + empty.url)).status, 404);
});

test('HUB-11: 同前缀相邻项目与目录链接不能用于预览、登记、外部打开、快照恢复', async t => {
  const { svc } = await bootService(t);
  const root = mkDir('hub-root-'), sibling = root + 'bar';
  const dir = path.join(root, 'nested'), relative = 'nested/a.md';
  fs.mkdirSync(dir);
  fs.mkdirSync(sibling);
  fs.writeFileSync(path.join(dir, 'a.md'), 'original');
  fs.writeFileSync(path.join(sibling, 'a.md'), 'other');
  const { thread_id: id } = await svc.invoke('create', { workspace: root });
  const { artifact: art } = await svc.invoke('artifacts.register', { id, relative });
  fs.renameSync(dir, dir + '.old');
  fs.symlinkSync(sibling, dir, process.platform === 'win32' ? 'junction' : 'dir');
  t.mock.method(svc.localTools, 'openWithLocalApp', () => ({ ok: true }));
  for (const op of ['artifacts.preview', 'artifacts.register', 'tools.open', 'file.open']) {
    await assert.rejects(svc.invoke(op, { id, relative }));
  }
  await assert.rejects(svc.invoke('artifacts.restore', { id, artifact_id: art.id, version_id: art.current_version_id }));
  assert.equal(fs.readFileSync(path.join(sibling, 'a.md'), 'utf8'), 'other');
  assert.equal(svc.localTools.openWithLocalApp.mock.callCount(), 0);
});

test('HUB-12: 打开器拒绝目录、脚本、解释器和内置 ID 冲突', () => {
  const root = mkDir('hub-app-'), tools = new LocalToolsStore(root);
  const add = (executable, id) => tools.saveConfig({ addApp: { name: '应用', executable, id } });
  assert.throws(() => add(root));
  for (const name of ['wrapper.cmd', 'python3.exe', 'node.exe', 'pwsh.exe']) {
    const file = path.join(root, name);
    fs.writeFileSync(file, '');
    assert.throws(() => add(file));
  }
  const file = path.join(root, 'editor.exe');
  fs.writeFileSync(file, '');
  assert.throws(() => add(file, 'system'));
});

test('HUB-13: 小额费用累积不丢失，同名连接分开汇总，余额只查询指定 HTTPS 服务', async t => {
  const { probeApiPrepaidBalance, UsageLedger } = await import('../studio/server/usage-ledger.mjs');
  const ledger = new UsageLedger(mkDir('hub-cost-'));
  for (const connectionId of ['a', 'b']) {
    ledger.record({ connectionId, connectionName: '同名', model: 'm', pricing: { inputPer1M: 1 },
      usage: { inputTokens: 2, outputTokens: 0, totalTokens: 2 } });
  }
  const summary = ledger.summarize();
  assert.equal(summary.totals.all.costs.USD, 0.000004);
  assert.equal(summary.byModel.length, 2);
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ is_available: true, balance_infos: [{ total_balance: '1.23' }] }));
  const placeholder = crypto.randomUUID();
  for (const url of ['https://otherdeepseek.com', 'https://api.deepseek.com.invalid', 'http://api.deepseek.com']) {
    assert.equal(await probeApiPrepaidBalance({ kind: 'api', url }, placeholder), null);
  }
  assert.equal(mock.mock.callCount(), 0);
  const { svc } = await bootService(t);
  const conn = svc.registry.get('api-1');
  t.mock.method(svc.registry, 'list', () => [conn]);
  t.mock.method(svc.registry.vault, 'get', async () => placeholder);
  const data = await svc.invoke('usage', { force: true });
  assert.equal(data.providers[0].balance.entries[0].total, 1.23);
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(JSON.stringify(data).includes(placeholder), false);
});

test('HUB-14: 多目录派单同步、引用升级、预览触发旧签收失效，清单拒绝错配与过期版本', async t => {
  const root = mkDir('hub-main-'), extra = mkDir('hub-extra-');
  const file = path.join(extra, 'a.md');
  fs.writeFileSync(file, 'one');
  const { svc } = await bootService(t, async () => ({ files: [file], text: '好' }));
  const { thread_id: id } = await svc.invoke('create', { workspace: root, workspaces: [root, extra] });
  const params = { id, root: extra, relative: 'a.md' };
  const { artifact } = await svc.invoke('artifacts.preview', params);
  assert.equal(artifact.versions[0].storage, 'reference');
  const { run_id } = await svc.invoke('send', { id, text: '写作' });
  await svc.scheduler.settle(id);
  assert.equal(svc.artifacts.get(id, artifact.id).versions[0].storage, 'snapshot');
  const item = { artifact_id: artifact.id, version_id: artifact.current_version_id, relative: 'a.md' };
  await assert.rejects(svc.invoke('manifest.save', { id, items: [{ ...item, relative: '../a.md' }] }));
  await assert.rejects(svc.invoke('manifest.save', { id, items: [{ ...item, version_id: 'missing' }] }));
  await svc.invoke('manifest.save', { id, items: [item] });
  await svc.invoke('run.signoff', { id, run_id, status: 'approved' });
  fs.writeFileSync(file, 'two');
  await svc.invoke('artifacts.preview', params);
  assert.equal(svc.scheduler.runs(id)[0].evidence.verification_state, 'stale');
  await assert.rejects(svc.invoke('manifest.send', { id }), { status: 409 });
});

test('HUB-15: 剧本标识与空步骤校验，批注保留像素、百分比边界、行侧与页码', async t => {
  const { svc } = await bootService(t);
  const { thread_id: id } = await svc.invoke('create', { workspace: mkDir('hub-ann-') });
  await assert.rejects(svc.invoke('playbooks.save', { name: '样例', steps: [null] }), { status: 400 });
  const pb = await svc.invoke('playbooks.save', { name: '样例', steps: [{ title: '步骤', instruction: '撰写' }] });
  assert.match((await svc.invoke('playbooks.render', { id: pb.id })).text, /撰写/);
  await svc.invoke('playbooks.remove', { id: pb.id });
  const add = anchor => svc.invoke('review.add', { id, file: 'file..txt', comment: '复核', anchor });
  assert.equal((await add({ type: 'region', unit: 'px', x: 320, w: 480, h: 100 })).anchor.w, 480);
  assert.equal((await add({ type: 'region', x: 80, w: 50, h: 100 })).anchor.w, 20);
  assert.equal((await add({ type: 'text-range', side: 'old' })).side, 'old');
  assert.equal((await add({ type: 'page-region', page: 3.5 })).anchor.page, 3);
  await assert.rejects(add({ type: 'time-range', start_sec: 'Infinity' }), { status: 400 });
});

test('HUB-16: MCP 写入声明和快照恢复与同项目其他会话互斥', async t => {
  const { svc } = await bootService(t, async () => ({ text: '好' }));
  const workspace = mkDir('hub-claim-');
  fs.writeFileSync(path.join(workspace, 'a.md'), '内容');
  const a = await svc.invoke('create', { workspace }), b = await svc.invoke('create', { workspace });
  const id = b.thread_id;
  const { artifact } = await svc.invoke('artifacts.register', { id, relative: 'a.md' });
  const claim = await svc.invoke('mcp.claim', { id: a.thread_id }, 'mcp');
  await assert.rejects(svc.invoke('send', { id, text: '写入' }), { status: 409 });
  await assert.rejects(svc.invoke('artifacts.restore', { id, artifact_id: artifact.id, version_id: artifact.current_version_id }), { status: 409 });
  await svc.invoke('mcp.release', { id: a.thread_id, claim_id: claim.claim_id }, 'mcp');
  assert.equal(svc.scheduler.resourceLocks.snapshot().length, 0);
});

test('HUB-17: 同会话写锁不可重入，错误或空回执不能释放锁，到期后其他会话可接手', async t => {
  const { svc } = await bootService(t, async () => ({ text: '完成' }));
  const workspace = mkDir('hub-lease-');
  const a = await svc.invoke('create', { workspace }), b = await svc.invoke('create', { workspace });
  const id = a.thread_id;
  svc.scheduler.claimExternal(id);
  await assert.rejects(svc.invoke('send', { id, text: '同一会话' }), { status: 409 });
  for (const claim_id of ['', 'old']) {
    await svc.invoke('mcp.release', { id, claim_id }, 'mcp');
    assert.equal(svc.scheduler.busy(id), true);
  }
  svc.scheduler.externalClaims.get(id).expiresAt = 0;
  await svc.invoke('send', { id: b.thread_id, text: '接手' });
  await svc.scheduler.settle(b.thread_id);
  assert.equal(svc.scheduler.resourceLocks.snapshot().length, 0);
});

test('HUB-18: 只签收真实当前版本，恢复触发失效，无关产物不误伤，删除后不可盲签', async t => {
  const { svc } = await bootService(t, async () => ({ text: '完成', files: ['a.md'] }));
  const workspace = mkDir('hub-version-'), file = path.join(workspace, 'a.md');
  fs.writeFileSync(file, 'A');
  const { thread_id: id } = await svc.invoke('create', { workspace });
  const { run_id } = await svc.invoke('send', { id, text: '交付' });
  await svc.scheduler.settle(id);
  const art = svc.artifacts.list(id)[0];
  const sign = version_ids => svc.invoke('run.signoff', { id, run_id, version_ids });
  await assert.rejects(sign(['missing']), { status: 409 });
  const approved = await sign();
  assert.deepEqual(approved.evidence.human_signoff.version_ids, [art.current_version_id]);
  for (const v of ['X', 'Y']) {
    fs.writeFileSync(path.join(workspace, 'b.md'), v);
    await svc.invoke('artifacts.register', { id, relative: 'b.md' });
  }
  assert.equal(svc.scheduler.runs(id)[0].evidence.verified, true);
  fs.writeFileSync(file, 'B');
  await assert.rejects(sign(), { status: 409 });
  await svc.invoke('artifacts.register', { id, relative: 'a.md' });
  await assert.rejects(sign([art.current_version_id]), { status: 409 });
  await sign();
  await svc.invoke('artifacts.restore', { id, artifact_id: art.id, version_id: art.current_version_id });
  assert.equal(svc.scheduler.runs(id)[0].evidence.verification_state, 'stale');
  await sign();
  fs.renameSync(file, file + '.moved');
  await svc.invoke('artifacts.refresh', { id });
  assert.equal(svc.scheduler.runs(id)[0].evidence.verification_state, 'stale');
  await assert.rejects(sign(), { status: 409 });
});

test('HUB-19: 小页游标不重复，二进制表格不按文本渲染，登记上限保留最新产物', async t => {
  const { svc } = await bootService(t, async ctx => {
    for (let i = 0; i < 5; i++) ctx.event({ kind: 'info', title: String(i) });
    return { text: '好' };
  });
  const workspace = mkDir('hub-page-');
  const { thread_id: id } = await svc.invoke('create', { workspace });
  await svc.invoke('send', { id, text: '测试' });
  await svc.scheduler.settle(id);
  const task_id = svc.scheduler.runs(id)[0].tasks[0].id;
  const page = before => svc.invoke('detail', { id, task_id, limit: 2, before });
  const p1 = await page(), p2 = await page(p1.events_next_before);
  assert.equal(p1.events.length, 2);
  assert.equal(p2.events.length, 2);
  assert.equal(new Set([...p1.events, ...p2.events].map(e => e.id)).size, 4);
  fs.writeFileSync(path.join(workspace, 'table.xlsx'), Buffer.from([0, 1, 2]));
  assert.equal((await svc.invoke('artifacts.preview', { id, relative: 'table.xlsx' })).mode, 'external');
  const rows = Array.from({ length: 201 }, (_, i) => ({ id: i }));
  svc.artifacts.saveAll(id, rows);
  assert.equal(svc.artifacts.list(id)[0].id, 0);
  assert.equal(svc.artifacts.list(id).length, 200);
});

test('HUB-20: 侧问并发互斥，清空后迟到结果不能复活历史', async t => {
  const pending = Promise.withResolvers();
  const { svc } = await bootService(t, () => pending.promise);
  const room = await svc.invoke('create', { workspace: mkDir('hub-side-clear-') });
  const id = room.thread_id;
  const ask = () => svc.invoke('side.ask', { id, member_id: room.participants.find(p => p.kind === 'codex').id, text: '问题' });
  const first = ask();
  const second = ask();
  await svc.invoke('side.clear', { id });
  pending.resolve({ text: '旧答复' });
  const results = await Promise.allSettled([first, second]);
  assert.equal(results[1].reason?.status, 409);
  assert.deepEqual((await svc.invoke('side.list', { id })).items, []);
});

test('HUB-21: 断开下载关闭流句柄，SVG 保持无脚本沙盒，HTML 拒发凭证', { timeout: 10000 }, async t => {
  const { svc } = await bootService(t);
  const root = mkDir('hub-stream-');
  const clip = path.join(root, 'clip.mp4');
  fs.writeFileSync(clip, '');
  fs.truncateSync(clip, 16 * 1024 * 1024);
  const nativeStream = fs.createReadStream;
  const closed = Promise.withResolvers();
  t.mock.method(fs, 'createReadStream', (file, opts) => {
    const stream = nativeStream(file, opts);
    if (path.basename(file) === 'clip.mp4') stream.once('close', () => closed.resolve(stream.closed));
    return stream;
  });
  const res = await fetch(svc.url + svc.media.issueGrant(clip).url);
  await res.body.cancel();
  assert.equal(await closed.promise, true);
  const svg = path.join(root, 'drawing.svg'), html = path.join(root, 'index.html');
  fs.writeFileSync(svg, '<svg/>');
  fs.writeFileSync(html, '<p>文本</p>');
  const response = await fetch(svc.url + svc.media.issueGrant(svg).url);
  assert.equal(response.headers.get('content-type'), 'image/svg+xml');
  assert.equal(response.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  await response.text();
  assert.throws(() => svc.media.issueGrant(html), { status: 415 });
});

test('HUB-22: agy 版本探测先于额度查询，异常退出仍触发后续熔断', async () => {
  const { readAntigravityUsageDetail } = await import('../adapters/local.mjs');
  const calls = [];
  let version = 'agy 1.1.10';
  const run = async (bin, args) => {
    calls.push(args);
    if (args[0] === '--version') return { stdout: version };
    throw Object.assign(new Error('模拟失败'), { stdout: '{"num_turns":1}' });
  };
  const probe = bin => readAntigravityUsageDetail({ bin, run });
  assert.equal((await probe('test-old')).status, 'unsupported');
  assert.deepEqual(calls, [['--version']]);
  version = 'agy version 1.5.22';
  assert.equal((await probe('test-new')).status, 'unsupported');
  assert.equal(calls.at(-1)[0], 'usage');
  await probe('test-new');
  assert.equal(calls.length, 3);
  version = '1.1.11';
  await probe('test-legacy');
  assert.deepEqual(calls.at(-1).slice(0, 2), ['-p', '/usage']);
});

test('HUB-23: 恢复历史版本前自动备份未登记的外部修改，绝不覆盖丢失', async t => {
  const { svc } = await bootService(t);
  const workspace = mkDir('hub-restore-guard-');
  const file = path.join(workspace, 'doc.md');
  fs.writeFileSync(file, '版本一初始内容');
  const { thread_id: id } = await svc.invoke('create', { workspace });
  const r1 = await svc.invoke('artifacts.register', { id, relative: 'doc.md', snapshot: true });
  const v1 = r1.artifact.versions[0];
  fs.writeFileSync(file, '版本二正式内容');
  await svc.invoke('artifacts.register', { id, relative: 'doc.md', snapshot: true });
  // 模拟用户在 VS Code 中保存了尚未在 Tenmor 中刷新的修改
  fs.writeFileSync(file, '用户在 VS Code 刚写好的珍贵未登记修改');
  const restored = await svc.invoke('artifacts.restore', { id, artifact_id: r1.artifact.id, version_id: v1.version_id });
  assert.equal(fs.readFileSync(file, 'utf8'), '版本一初始内容');
  assert.ok(restored.backed_up_version, '必须先自动备份未登记修改为独立快照版本');
  assert.equal(restored.backed_up_version.storage, 'snapshot');
  // 可随时再恢复回那份未登记修改
  await svc.invoke('artifacts.restore', { id, artifact_id: r1.artifact.id, version_id: restored.backed_up_version.version_id });
  assert.equal(fs.readFileSync(file, 'utf8'), '用户在 VS Code 刚写好的珍贵未登记修改');
});

test('HUB-24: 交付证明严格区分等待执行(queued)与进行中(running)', async () => {
  const { buildEvidence } = await import('../studio/server/journal.mjs');
  const ev = buildEvidence({
    id: 'run-q',
    status: 'running',
    tasks: [
      { id: 't1', phase: 'work', name: 'Antigravity', title: '梳理需求', status: 'completed' },
      { id: 't2', phase: 'work', name: 'Codex', title: '修复逻辑', status: 'running' },
      { id: 't3', phase: 'work', name: 'Codex', title: '补充测试', status: 'queued' },
    ],
  });
  assert.ok(ev.unverified_items.includes('Codex · 修复逻辑（进行中）'));
  assert.ok(ev.unverified_items.includes('Codex · 补充测试（等待执行）'));
  assert.ok(!ev.unverified_items.includes('Codex · 补充测试（进行中）'));
});

test('HUB-25: 裸文件名与尾部路径自动在项目子目录解析，多同名返回候选，缺失文件不误报项目之外', async () => {
  const { previewReference } = await import('../studio/server/desktop.mjs');
  const root = mkDir('hub-ref-search-');
  fs.mkdirSync(path.join(root, 'studio', 'server'), { recursive: true });
  fs.mkdirSync(path.join(root, 'plugin', 'server'), { recursive: true });
  fs.writeFileSync(path.join(root, 'studio', 'server', 'journal.mjs'), 'export const ok = 1;\n');
  fs.writeFileSync(path.join(root, 'studio', 'server', 'index.mjs'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(root, 'plugin', 'server', 'index.mjs'), 'export const b = 2;\n');

  // 唯一子目录裸文件名直接命中
  const single = previewReference(root, 'journal.mjs:1');
  assert.equal(single.relative, 'studio/server/journal.mjs');
  assert.match(single.text, /export const ok = 1/);

  // 尾部路径也精确命中
  const suffix = previewReference(root, 'plugin/server/index.mjs');
  assert.equal(suffix.relative, 'plugin/server/index.mjs');

  // 多处同名文件返回 ambiguous_file 候选而不是误报项目之外
  assert.throws(() => previewReference(root, 'index.mjs'), (err) => {
    assert.equal(err.code, 'ambiguous_file');
    assert.equal(err.meta.candidates.length, 2);
    return true;
  });

  // 确实不存在的相对文件提示未找到，不误报项目之外
  assert.throws(() => previewReference(root, 'not-exists-file.mjs'), /未找到文件/);
});

test('HUB-26: 零依赖 OOXML 解析器支持 .docx 标题/表格直读与 .xlsx 多工作表直读，无效文件优雅降级', async t => {
  const { parseDocxPreview, parseXlsxPreview } = await import('../studio/server/office-preview.mjs');
  const { previewReference } = await import('../studio/server/desktop.mjs');
  const zlib = await import('node:zlib');

  // 构建最小合法标准 ZIP（STORE/DEFLATE 均支持，此处用 DEFLATE 检验真实解压链路）
  const makeZip = (entries) => {
    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      crcTable[n] = c >>> 0;
    }
    const crc32 = (b) => {
      let c = 0xffffffff;
      for (let i = 0; i < b.length; i += 1) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const [name, content] of entries) {
      const nameBuf = Buffer.from(name, 'utf8');
      const raw = Buffer.from(content, 'utf8');
      const comp = zlib.deflateRawSync(raw);
      const crc = crc32(raw);
      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0);
      lh.writeUInt16LE(20, 4);
      lh.writeUInt16LE(8, 8);
      lh.writeUInt32LE(crc, 14);
      lh.writeUInt32LE(comp.length, 18);
      lh.writeUInt32LE(raw.length, 22);
      lh.writeUInt16LE(nameBuf.length, 26);
      locals.push(lh, nameBuf, comp);

      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0);
      ch.writeUInt16LE(20, 4);
      ch.writeUInt16LE(20, 6);
      ch.writeUInt16LE(8, 10);
      ch.writeUInt32LE(crc, 16);
      ch.writeUInt32LE(comp.length, 20);
      ch.writeUInt32LE(raw.length, 24);
      ch.writeUInt16LE(nameBuf.length, 28);
      ch.writeUInt32LE(offset, 42);
      centrals.push(ch, nameBuf);
      offset += lh.length + nameBuf.length + comp.length;
    }
    const cdBuf = Buffer.concat(centrals);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cdBuf, eocd]);
  };

  const root = mkDir('hub-office-');
  const docxPath = path.join(root, 'report.docx');
  const docxXml = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>项目验收总结</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>核心结论：</w:t></w:r><w:r><w:t>全部模块已通过实测。</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>模块</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>状态</w:t></w:r></w:p></w:tc></w:tr>
    <w:tr><w:tc><w:p><w:r><w:t>侧边栏查看器</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>已通过</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
  </w:body></w:document>`;
  fs.writeFileSync(docxPath, makeZip([['word/document.xml', docxXml]]));

  const parsedDoc = parseDocxPreview(docxPath);
  assert.equal(parsedDoc.stats.tables, 1);
  assert.equal(parsedDoc.blocks[0].type, 'heading');
  assert.equal(parsedDoc.blocks[0].text, '项目验收总结');
  assert.equal(parsedDoc.blocks[2].type, 'table');
  assert.equal(parsedDoc.blocks[2].rows[1][0], '侧边栏查看器');

  const xlsxPath = path.join(root, 'metrics.xlsx');
  fs.writeFileSync(xlsxPath, makeZip([
    ['xl/sharedStrings.xml', '<sst><si><t>季度</t></si><si><t>营收</t></si><si><t>Q4</t></si></sst>'],
    ['xl/workbook.xml', '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="总览" r:id="rId1"/><sheet name="明细" r:id="rId2"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>98.5</v></c></row></sheetData></worksheet>'],
    ['xl/worksheets/sheet2.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>说明</t></is></c></row></sheetData></worksheet>'],
  ]));
  const parsedXlsx = parseXlsxPreview(xlsxPath);
  assert.equal(parsedXlsx.sheets.length, 2);
  assert.equal(parsedXlsx.sheets[0].name, '总览');
  assert.deepEqual(parsedXlsx.sheets[0].rows[1], ['Q4', '98.5']);
  assert.equal(parsedXlsx.sheets[1].name, '明细');

  // 通过 previewReference 直接侧边栏读取 .docx 与 .xlsx
  const refDoc = previewReference(root, 'report.docx');
  assert.equal(refDoc.kind, 'docx');
  assert.equal(refDoc.docx.stats.tables, 1);
  const refXlsx = previewReference(root, 'metrics.xlsx');
  assert.equal(refXlsx.kind, 'xlsx');
  assert.equal(refXlsx.xlsx.sheets.length, 2);

  // 无效二进制伪装文件优雅返回 null
  const bad = path.join(root, 'corrupt.docx');
  fs.writeFileSync(bad, Buffer.from([1, 2, 3, 4]));
  assert.equal(parseDocxPreview(bad), null);

  // 畸形超大 Unicode 实体、代理区实体与双层转义（&amp;lt;）均安全无双重反转义
  const weirdDoc = path.join(root, 'weird.docx');
  fs.writeFileSync(weirdDoc, makeZip([['word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>正常&#99999999;&#xD800;&amp;lt;tag&amp;gt;文本</w:t></w:r></w:p></w:body></w:document>']]));
  const parsedWeird = parseDocxPreview(weirdDoc);
  assert.equal(parsedWeird.blocks[0].text, '正常&lt;tag&gt;文本');

  const { svc } = await bootService(t);
  const ws = mkDir('hub-ext-open-');
  const { thread_id: tid } = await svc.invoke('create', { workspace: ws });
  await assert.rejects(
    svc.invoke('file.open', { id: tid, relative: weirdDoc, allow_external: true }, 'plugin'),
    { status: 403 },
  );
});

test('HUB-28: 正在进行的任务支持撤回重编并释放写锁，备忘支持原地编辑，历史消息编辑安全开分支不丢附件', async (t) => {
  let startedResolve;
  const started = new Promise((r) => { startedResolve = r; });
  const { svc } = await bootService(t, async (ctx) => {
    if (ctx.text.includes('挂起撤回任务')) {
      startedResolve();
      return new Promise((_, reject) => {
        ctx.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    }
    return { text: '收到并执行：' + ctx.text };
  });

  const ws = mkDir('hub-recall-');
  fs.writeFileSync(path.join(ws, '需求说明.txt'), '原始附件内容', 'utf8');
  const { thread_id: tid } = await svc.invoke('create', { title: '撤回与编辑测试', workspace: ws });
  const att = await svc.invoke('attach', { id: tid, relative: '需求说明.txt' });

  // 1. 先跑完一轮正常历史消息（带附件与引用）
  const firstAck = await svc.invoke('send', {
    id: tid,
    text: '第一轮历史消息',
    attachments: [att.id],
    quotes: [{ author: '评审', excerpt: '请重点关注边界条件' }],
  });
  await svc.scheduler.settle(tid);
  const firstUserMsg = svc.store.getMessages(tid).find((m) => m.sender === 'user' && m.run_id === firstAck.run_id);
  assert.ok(firstUserMsg);

  // 2. 备忘支持原地编辑且持久化
  const memoMsg = await svc.invoke('send', { id: tid, text: '初始备忘', memo: true });
  const editedMemo = await svc.invoke('message.edit', { id: tid, message_id: memoMsg.id, text: '更新后的备忘' });
  assert.equal(editedMemo.summary, '更新后的备忘');
  assert.ok(editedMemo.edited_at);
  assert.equal(svc.store.getMessages(tid).find((m) => m.id === memoMsg.id).summary, '更新后的备忘');
  // 非备忘普通消息禁止走原地覆盖接口
  await assert.rejects(
    svc.invoke('message.edit', { id: tid, message_id: firstUserMsg.id, text: '非法覆盖' }),
    { status: 400 },
  );

  // 3. 发起一个正在执行中的任务，然后立即撤回重编
  const runningAck = await svc.invoke('send', {
    id: tid,
    text: '挂起撤回任务：请生成季度分析',
    attachments: [att.id],
    quotes: [{ author: 'Codex', excerpt: '引用上下文段落' }],
  });
  await started;
  const runningUserMsg = svc.store.getMessages(tid).find((m) => m.sender === 'user' && m.run_id === runningAck.run_id);
  assert.ok(runningUserMsg);
  assert.equal(svc.scheduler.busy(tid), true);

  const recalled = await svc.invoke('recall', { id: tid, message_id: runningUserMsg.id });
  assert.equal(recalled.ok, true);
  assert.equal(recalled.recalled.text, '挂起撤回任务：请生成季度分析');
  assert.equal(recalled.recalled.attachments.length, 1);
  assert.equal(recalled.recalled.attachments[0].id, att.id);
  assert.equal(recalled.recalled.quotes[0].excerpt, '引用上下文段落');
  assert.equal(svc.scheduler.busy(tid), false);
  assert.equal(svc.scheduler.resourceLocks.snapshot().length, 0);
  assert.equal(svc.store.getThread(tid).status, 'idle');
  assert.equal(svc.scheduler.getRun(tid, runningAck.run_id).status, 'withdrawn');
  assert.equal(svc.store.getMessages(tid).some((m) => m.id === runningUserMsg.id), false);

  // 空闲时再调用 recall 应返回 409
  await assert.rejects(svc.invoke('recall', { id: tid, message_id: firstUserMsg.id }), { status: 409 });

  // 4. 历史普通用户消息编辑：通过 exclude_message: true 安全开分支并克隆原附件，原历史完整无损
  const forked = await svc.invoke('fork', {
    id: tid,
    message_id: firstUserMsg.id,
    exclude_message: true,
    extra_attachments: [att.id],
  });
  assert.equal(svc.store.getMessages(forked.thread_id).length, 0);
  // 新分支能正常使用被克隆的原附件重发修改后的消息
  const reAck = await svc.invoke('send', {
    id: forked.thread_id,
    text: '修改后的第一轮需求',
    attachments: [att.id],
  });
  await svc.scheduler.settle(forked.thread_id);
  assert.equal(svc.scheduler.getRun(forked.thread_id, reAck.run_id).status, 'completed');
  // 原会话历史完好保留
  assert.equal(svc.store.getMessages(tid).some((m) => m.id === firstUserMsg.id && m.summary === '第一轮历史消息'), true);
});
