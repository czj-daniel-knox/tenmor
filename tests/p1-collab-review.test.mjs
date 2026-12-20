import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, write } from '../shared/io.mjs';
import { listen } from '../studio/server/service.mjs';
import { parsePorcelainV2Z, getWorkspaceDiffAsync, detectProjectRules } from '../studio/server/workspace-index.mjs';
import { StudioStore } from '../studio/server/store.mjs';
import { Scheduler } from '../studio/server/scheduler.mjs';
import { Materials } from '../adapters/api.mjs';

const mkDir = (prefix) => fs.mkdtempSync(path.join(ROOT, 'temp', prefix));
const catalog = [
  { id: 'antigravity', kind: 'antigravity', name: 'Antigravity', builtin: true, status: 'ready', models: [{ id: 'm1', name: 'M1', levels: [] }], defaultModel: 'm1' },
  { id: 'codex', kind: 'codex', name: 'Codex', builtin: true, status: 'ready', models: [{ id: 'c1', name: 'C1', levels: [] }], defaultModel: 'c1' },
  { id: 'remote', kind: 'api', name: '外部顾问', status: 'ready', url: 'https://api.example.com/v1', models: [{ id: 'r1', name: 'R1', levels: [] }], defaultModel: 'r1' },
];

test('P1-01: 共享状态卡冻结并按需注入本地成员，绝不自动注入 API 顾问，且记录 usedContext 溯源', async () => {
  const dir = mkDir('p1-ctx-');
  const store = new StudioStore(dir);
  const materials = new Materials(dir);
  const t = store.createConversation({ workspace: dir }, catalog);
  const id = t.thread_id;
  store.member(id, { action: 'add', connection_id: 'remote' }, catalog);
  store.updateContext(id, {
    goal: '保持极简架构',
    decisions: ['禁止引入 SQLite'],
    contracts: ['所有 API 返回 JSON'],
  });

  const received = [];
  const registry = { list: () => catalog, get: (cid) => catalog.find((c) => c.id === cid) };
  const s = new Scheduler({
    store,
    materials,
    registry,
    execute: async (ctx) => {
      received.push({ kind: ctx.member.kind, phase: ctx.phase, text: ctx.text });
      if (ctx.phase === 'plan') {
        const ticket = ctx.text.match(/"dispatch":"([a-f0-9]+)"/)?.[1];
        return {
          text: JSON.stringify({
            dispatch: ticket,
            message: '派给 Codex 执行',
            tasks: [{ member: 2, instruction: '实现功能' }],
          }),
        };
      }
      return { text: '执行完毕' };
    },
  });

  const ack = await s.send(id, { text: '按约定开发模块' });
  await s.settle(id);
  const run = s.getRun(id, ack.run_id);
  assert.ok(received[0].text.includes('禁止引入 SQLite'), '主 Agent 规划应收到共享状态卡');
  assert.ok(received[1].text.includes('所有 API 返回 JSON'), '本地成员任务应收到共享状态卡');
  assert.deepEqual(run.tasks[0].usedContext?.fields, ['goal', 'decisions', 'contracts']);
  assert.deepEqual(run.tasks[1].usedContext?.fields, ['goal', 'decisions', 'contracts']);
  assert.equal(run.evidence?.verified, undefined); // overview 携带 evidence，runs(id)[0] 可读
  assert.equal(s.runs(id)[0].evidence.verified, true);
});

test('P1-02: 异步 Git porcelain=v2 -z 精确解析重命名、中文路径与新增文件，且自由会话禁止穿透上层仓库', async () => {
  const repo = mkDir('p1-git-');
  const git = (args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', windowsHide: true });
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Test']);
  fs.writeFileSync(path.join(repo, '旧文件.txt'), 'line1\nline2\n', 'utf8');
  git(['add', '.']);
  git(['commit', '-m', 'init']);

  // 重命名 + 新增未跟踪文件
  git(['mv', '旧文件.txt', '新 文件.txt']);
  fs.appendFileSync(path.join(repo, '新 文件.txt'), 'line3\n', 'utf8');
  fs.writeFileSync(path.join(repo, '新增.md'), '# hello\n', 'utf8');

  const diff = await getWorkspaceDiffAsync(repo, '新 文件.txt');
  assert.equal(diff.is_git, true);
  assert.ok(diff.head.length >= 4);
  const renamed = diff.files.find((f) => f.path === '新 文件.txt');
  assert.ok(renamed, '应正确解析含空格中文重命名路径');
  assert.equal(renamed.old_path, '旧文件.txt');
  assert.ok(diff.files.some((f) => f.path === '新增.md' && f.status === '??'));

  // 在该仓库内部建子目录模拟自由会话目录，unassigned=true 必须隔离不穿透上层 Git
  const sub = path.join(repo, 'rooms', 'room-free-1');
  fs.mkdirSync(sub, { recursive: true });
  const isolated = await getWorkspaceDiffAsync(sub, '', { unassigned: true });
  assert.equal(isolated.is_git, false);
  assert.equal(isolated.isolated_from_parent, true);

  // parsePorcelainV2Z 边界测试
  const sample = '2 RM N... 100644 100644 100644 abc def R100 new name -> arrow.js\0old name.js\0? untracked.txt\0';
  const parsed = parsePorcelainV2Z(sample);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].path, 'new name -> arrow.js');
  assert.equal(parsed[0].old_path, 'old name.js');
  assert.equal(parsed[1].status, '??');
});

test('P1-03: Diff 行级批注 → 打包定向返工 → 状态自动流转，跨会话待处理中心与交接包完整工作', async (t) => {
  const dir = mkDir('p1-review-');
  write(path.join(dir, 'connections.json'), catalog);
  let lastPrompt = '';
  let failNext = false;
  const service = await listen({
    port: 0,
    dataDir: dir,
    background: false,
    execute: async (ctx) => {
      lastPrompt = ctx.text;
      if (failNext) {
        failNext = false;
        throw Object.assign(new Error('429 quota exceeded'), { quota: true });
      }
      ctx.event({ kind: 'commandExecution', title: 'npm test', status: 'done', exit: 0 });
      return { text: '已按批注完成修订' };
    },
  });
  t.after(() => service.close());

  const created = await service.invoke('create', { title: '审阅测试', workspace: dir });
  const id = created.thread_id;
  const codexMember = created.participants.find((p) => p.kind === 'codex');

  // 添加两条行级批注
  const a1 = await service.invoke('review.add', { id, file: 'src/app.js', start_line: 12, end_line: 12, comment: '这里缺少空值校验', snippet: 'const x = a.b;' });
  const a2 = await service.invoke('review.add', { id, file: 'src/app.js', start_line: 25, end_line: 28, comment: '建议拆成独立函数' });
  assert.equal((await service.invoke('review.list', { id })).length, 2);

  // 打包发送给 Codex 返工
  const sent = await service.invoke('review.send', { id, target: codexMember.id, sync: false });
  assert.equal(sent.sent_count, 2);
  await service.scheduler.settle(id);
  assert.match(lastPrompt, /src\/app\.js:L12/);
  assert.match(lastPrompt, /这里缺少空值校验/);
  assert.match(lastPrompt, /L25-L28/);

  // 轮次完成后，已发送批注自动流转为 responded，交付证据卡记录命令验证数
  const afterAnns = await service.invoke('review.list', { id });
  assert.ok(afterAnns.every((a) => a.status === 'responded'));
  const room = await service.invoke('room', { id });
  assert.equal(room.runs[0].evidence.commands_run, 1);
  assert.equal(room.runs[0].evidence.verified, true);

  // 触发 quota 失败后，待处理中心可读到该项，并能一键生成交接包
  failNext = true;
  const qAck = await service.invoke('send', { id, target: codexMember.id, text: '再改一处', ignore_mention: true });
  await service.scheduler.settle(id);
  const pending = await service.invoke('pending.list', {});
  assert.ok(pending.some((p) => p.thread_id === id && p.status === 'quota'));
  const failedTaskId = service.scheduler.getRun(id, qAck.run_id).tasks[0].id;
  const pkt = await service.invoke('handoff.prepare', { id, task_id: failedTaskId });
  assert.match(pkt.text, /任务交接/);
  assert.ok(pkt.candidates.some((c) => c.kind === 'antigravity'));
});

test('P1-04: 项目规则文件只读感知（自由会话隔离）与 Journal 高频事件节流写盘', async () => {
  const dir = mkDir('p1-rules-');
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Repo Rules\nAlways test.\n', 'utf8');
  const found = await detectProjectRules(dir, { unassigned: false });
  assert.equal(found.length, 1);
  assert.equal(found[0].name, 'AGENTS.md');
  const blocked = await detectProjectRules(dir, { unassigned: true });
  assert.equal(blocked.length, 0, '自由会话不得继承外部项目规则');

  // 验证 Journal 高频非紧急事件走合并节流，而非每条事件都全量刷盘
  const dataDir = mkDir('p1-journal-');
  const store = new StudioStore(dataDir);
  const materials = new Materials(dataDir);
  const t = store.createConversation({ workspace: dir }, catalog);
  const registry = { list: () => catalog, get: (cid) => catalog.find((c) => c.id === cid) };
  const s = new Scheduler({
    store,
    materials,
    registry,
    execute: async (ctx) => {
      for (let i = 0; i < 25; i++) ctx.event({ kind: 'step', title: `步骤 ${i}` });
      return { text: '完成' };
    },
  });
  let writeCount = 0;
  const origWriteNow = s._writeRunNow.bind(s);
  s._writeRunNow = (...args) => {
    writeCount += 1;
    return origWriteNow(...args);
  };
  await s.send(t.thread_id, { text: '@Codex 高频进度测试' });
  await s.settle(t.thread_id);
  s.flushPending();
  assert.ok(writeCount < 10, `25 条高频步骤事件应被节流合并写盘，实际写盘次数=${writeCount}`);
});
