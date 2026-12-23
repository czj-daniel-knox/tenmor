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

  // 5. 协作剧本与长日志游标分页
  const pbs = await svc.invoke('playbooks.list');
  assert.ok(pbs.length >= 4);
  const rendered = await svc.invoke('playbooks.render', { playbook_id: 'builtin-media-video', topic: '产品发布短片' });
  assert.match(rendered.text, /产品发布短片/);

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
