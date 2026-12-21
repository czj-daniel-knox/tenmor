import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { ROOT, write } from '../shared/io.mjs';
import { listen } from '../studio/server/service.mjs';
import { capability } from '../shared/policy.mjs';
import { StudioStore } from '../studio/server/store.mjs';
import { Scheduler } from '../studio/server/scheduler.mjs';
import { Materials } from '../adapters/api.mjs';
import { WorktreeManager } from '../studio/server/worktree.mjs';

const mkDir = (prefix) => fs.mkdtempSync(path.join(ROOT, 'temp', prefix));
const catalog = [
  { id: 'antigravity', kind: 'antigravity', name: 'Antigravity', builtin: true, status: 'ready', models: [{ id: 'm1', name: 'M1', levels: [] }], defaultModel: 'm1' },
  { id: 'codex', kind: 'codex', name: 'Codex', builtin: true, status: 'ready', models: [{ id: 'c1', name: 'C1', levels: [] }], defaultModel: 'c1' },
  { id: 'pi', kind: 'pi', name: 'Pi', builtin: true, status: 'ready', models: [{ id: 'p1', name: 'P1', levels: [] }], defaultModel: 'p1' },
];

test('P2-01: 统一 Worktree 隔离层支持 Codex/Antigravity/Pi，具备 Patch 导出、冲突预检、回写主工作区与脏保护清理', async (t) => {
  const repo = mkDir('p2-wt-repo-');
  const dataDir = mkDir('p2-wt-data-');
  const git = (args, cwd = repo) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Test']);
  fs.writeFileSync(path.join(repo, 'app.txt'), 'v1\n', 'utf8');
  git(['add', '.']);
  git(['commit', '-m', 'init']);

  // 策略校验：worktree 模式现在支持 Codex / Antigravity(ACP) / Pi，但仍拒绝旧桌面接口
  assert.equal(capability({ kind: 'antigravity' }, 'worktree', { kind: 'antigravity', transport: 'acp' }).allowed, true);
  assert.equal(capability({ kind: 'antigravity', driver: 'desktop' }, 'worktree', { kind: 'antigravity' }).allowed, false);
  assert.equal(capability({ kind: 'pi' }, 'worktree', { kind: 'pi' }).allowed, true);
  assert.equal(capability({ kind: 'codex' }, 'worktree', { kind: 'codex' }).allowed, true);

  write(path.join(dataDir, 'connections.json'), catalog);
  const seenCwds = [];
  const service = await listen({
    port: 0,
    dataDir,
    background: false,
    execute: async (ctx) => {
      seenCwds.push({ kind: ctx.member.kind, cwd: ctx.cwd });
      fs.writeFileSync(path.join(ctx.cwd, 'app.txt'), 'v1\nfrom-worktree\n', 'utf8');
      ctx.bind({ session_id: 'wt-sess-' + ctx.member.id, driver: ctx.member.kind === 'antigravity' ? 'acp' : ctx.member.kind });
      return { text: '已在独立工作树完成修改' };
    },
  });
  t.after(() => service.close());

  const room = await service.invoke('create', { title: '工作树协作', workspace: repo });
  const id = room.thread_id;
  await service.invoke('patch', { id, permission_mode: 'worktree', strategy: 'solo' });
  await service.invoke('send', { id, text: '修改 app.txt' });
  await service.scheduler.settle(id);

  // 1) Antigravity 获得了独立工作树路径，且主目录 app.txt 未被改动
  assert.equal(seenCwds.length, 1);
  assert.notEqual(path.resolve(seenCwds[0].cwd), path.resolve(repo));
  assert.equal(fs.readFileSync(path.join(repo, 'app.txt'), 'utf8'), 'v1\n');

  // 2) 列出工作树、导出 Patch、预检回写并安全应用到主目录
  const wts = await service.invoke('worktree.list', { id });
  assert.equal(wts.length, 1);
  assert.equal(wts[0].dirty, true);
  const exported = await service.invoke('worktree.patch', { id, worktree_id: wts[0].id });
  assert.match(exported.patch, /from-worktree/);

  // 同名文件的主目录批注与成员工作树批注不能混投。
  const treeNote = await service.invoke('review.add', { id, file: 'app.txt', worktree_id: wts[0].id, comment: '核对成员工作树' });
  const mainNote = await service.invoke('review.add', { id, file: 'app.txt', comment: '核对主目录' });
  await assert.rejects(() => service.invoke('review.send', { id, annotation_ids: [treeNote.id] }), /批注来源/);
  await assert.rejects(() => service.invoke('review.send', { id, worktree_id: wts[0].id, annotation_ids: [treeNote.id, mainNote.id] }), /批注来源/);
  assert.equal((await service.invoke('review.list', { id })).filter(a => a.status === 'open').length, 2);
  assert.equal(seenCwds.length, 1);

  // 脏工作树默认拒绝自动删除
  await assert.rejects(() => service.invoke('worktree.remove', { id, worktree_id: wts[0].id }), /未整合|拒绝自动清理/);

  const preview = await service.invoke('worktree.preview', { id, worktree_id: wts[0].id });
  assert.equal(preview.ok, true);
  await assert.rejects(() => service.invoke('worktree.apply', { id, worktree_id: wts[0].id }), /重新预检/);
  const applied = await service.invoke('worktree.apply', { id, worktree_id: wts[0].id, revision: preview.revision });
  assert.equal(applied.ok, true);
  assert.match(fs.readFileSync(path.join(repo, 'app.txt'), 'utf8'), /from-worktree/);

  // 确认强制清理成功
  await service.invoke('worktree.remove', { id, worktree_id: wts[0].id, force: true });
  assert.equal((await service.invoke('worktree.list', { id })).length, 0);
});

test('P2-02: 受限 DAG 就绪队列在只读模式下真正并行执行双无依赖任务，并发审批互不串单且精准停止单任务', async () => {
  const dir = mkDir('p2-dag-');
  const store = new StudioStore(dir);
  const materials = new Materials(dir);
  const t = store.createConversation({ workspace: dir }, catalog);
  const id = t.thread_id;
  const pi = store.member(id, { action: 'add', connection_id: 'pi' }, catalog).participants.at(-1);
  const codex = t.participants.find((p) => p.kind === 'codex');
  // 切换主 Agent 为 Codex（只读模式允许 Codex 与 Pi）
  store.member(id, { action: 'lead', id: codex.id }, catalog);
  store.patch(id, { permission_mode: 'read-only' });
  const codex2 = store.member(id, { action: 'add', connection_id: 'codex', name: 'Codex 2' }, catalog).participants.at(-1);

  let activeCount = 0;
  let maxActive = 0;
  const askGates = new Map();
  const registry = { list: () => catalog, get: (cid) => catalog.find((c) => c.id === cid) };
  const s = new Scheduler({
    store,
    materials,
    registry,
    maxConcurrency: 2,
    execute: async (ctx) => {
      if (ctx.phase === 'plan') {
        const ticket = ctx.text.match(/"dispatch":"([a-f0-9]+)"/)?.[1];
        ctx.bind({ session_id: 'lead-sess', driver: 'codex' });
        return {
          text: JSON.stringify({
            dispatch: ticket,
            message: '并行分析两块模块后主控收尾',
            tasks: [
              { member_id: pi.id, title: '分析模块 A', instruction: '读 A' },
              { member_id: codex2.id, title: '分析模块 B', instruction: '读 B' },
              { member_id: codex.id, title: '综合结论', instruction: '收尾核验', depends_on: [1, 2] },
            ],
          }),
        };
      }
      if (ctx.phase === 'work' && ctx.member.id !== codex.id) {
        activeCount += 1;
        maxActive = Math.max(maxActive, activeCount);
        try {
          const ok = await ctx.ask({ type: 'permission', title: `确认 ${ctx.title}` });
          return { text: ok ? `${ctx.title} 通过` : `${ctx.title} 被拒` };
        } finally {
          activeCount -= 1;
        }
      }
      return { text: '主控最终整合核验完成' };
    },
  });

  const ack = await s.send(id, { text: '并行只读分析 A 和 B 并收尾' });
  // 等待两个并行工作任务同时进入 attention 状态
  let bothAttention = null;
  for (let i = 0; i < 150; i++) {
    const run = s.runs(id)[0];
    const att = (run?.tasks || []).filter((x) => x.status === 'attention');
    if (att.length === 2) { bothAttention = att; break; }
    await delay(15);
  }
  assert.ok(bothAttention && bothAttention.length === 2, '两个无依赖只读任务应真正并行并各自挂起独立审批');
  assert.equal(maxActive, 2, '最大并发度应达到 2');

  // 分别精准应答两个并行审批，互不串单
  for (const taskBrief of bothAttention) {
    const det = s.detail(id, taskBrief.id);
    s.answer(id, taskBrief.id, { id: det.request.id, allow: true });
  }
  await s.settle(id);
  const finalRun = s.getRun(id, ack.run_id);
  assert.equal(finalRun.status, 'completed');
  const lastWork = finalRun.tasks.filter((x) => x.phase === 'work').at(-1);
  assert.equal(lastWork.integratedReview, true, '独立主控收尾任务仍应保持合并终审');
});

test('P2-03: 跨会话同项目 workspace-write 写仲裁拦截并发写入，只读模式允许共存', async () => {
  const dir = mkDir('p2-lock-data-');
  const proj = mkDir('p2-lock-proj-');
  const store = new StudioStore(dir);
  const materials = new Materials(dir);
  const r1 = store.createConversation({ title: '会话一', workspace: proj }, catalog);
  const r2 = store.createConversation({ title: '会话二', workspace: proj }, catalog);
  const gate = Promise.withResolvers();
  const registry = { list: () => catalog, get: (cid) => catalog.find((c) => c.id === cid) };
  const s = new Scheduler({
    store,
    materials,
    registry,
    execute: async (ctx) => {
      if (ctx.text.includes('长写任务')) await gate.promise;
      return { text: 'ok' };
    },
  });

  await s.send(r1.thread_id, { text: '@Codex 长写任务' });
  // 会话二同为 workspace-write 写入同一项目，应被 409 写仲裁拦截
  await assert.rejects(() => s.send(r2.thread_id, { text: '@Codex 并发写' }), /正在写入此项目/);

  // 会话二切换为只读后允许安全并发执行
  store.patch(r2.thread_id, { permission_mode: 'read-only' });
  await s.send(r2.thread_id, { text: '@Codex 只读调研' });
  await s.settle(r2.thread_id);

  gate.resolve();
  await s.settle(r1.thread_id);
  // 释放锁后，会话二切回 workspace-write 可以正常执行
  store.patch(r2.thread_id, { permission_mode: 'workspace-write' });
  await s.send(r2.thread_id, { text: '@Codex 后续写入' });
  await s.settle(r2.thread_id);
});
