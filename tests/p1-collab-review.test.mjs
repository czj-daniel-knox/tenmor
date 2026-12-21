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

test('P1-05: 多文件夹项目（含本地文件建项目）支持切换目录查看规则/Diff 且同步附加目录给本地成员', async (t) => {
  const dir1 = mkDir('p1-multi-a-');
  const dir2 = mkDir('p1-multi-b-');
  const outside = mkDir('p1-multi-out-');
  const dataDir = mkDir('p1-multi-data-');
  fs.writeFileSync(path.join(dir1, 'AGENTS.md'), '# Repo A Rules\n', 'utf8');
  fs.writeFileSync(path.join(dir2, 'CLAUDE.md'), '# Repo B Rules\n', 'utf8');
  const focusFile = path.join(dir2, 'spec.md');
  fs.writeFileSync(focusFile, '# Multi-Root Spec\n', 'utf8');

  write(path.join(dataDir, 'connections.json'), catalog);
  const seenPrompts = [];
  const service = await listen({
    port: 0,
    dataDir,
    background: false,
    execute: async (ctx) => {
      seenPrompts.push(ctx.text);
      ctx.bind({ session_id: 'sess-multi-' + seenPrompts.length, driver: 'codex' });
      return { text: '已确认多目录项目边界' };
    },
  });
  t.after(() => service.close());

  const saved = await service.invoke('project.save', { name: '前后端联调项目', folders: [dir1], files: [focusFile] });
  assert.equal(saved.name, '前后端联调项目');
  assert.equal(saved.folders.length, 2);
  assert.deepEqual(saved.files, [focusFile]);

  const created = await service.invoke('create', { title: '多目录会话', project_id: saved.id });
  assert.equal(created.workspaces.length, 2);
  assert.equal(created.project_name, '前后端联调项目');
  assert.deepEqual(created.project_files, [focusFile]);

  const rulesA = await service.invoke('rules', { id: created.thread_id, root: dir1 });
  assert.equal(rulesA[0].name, 'AGENTS.md');
  const rulesB = await service.invoke('rules', { id: created.thread_id, root: dir2 });
  assert.equal(rulesB[0].name, 'CLAUDE.md');

  // 禁止借 root 参数越界读取不属于本项目的外部目录
  await assert.rejects(() => service.invoke('rules', { id: created.thread_id, root: outside }), /不属于当前项目/);

  const codex = created.participants.find((p) => p.kind === 'codex');
  await service.invoke('send', { id: created.thread_id, target: codex.id, text: '核对项目目录', ignore_mention: true });
  await service.scheduler.settle(created.thread_id);
  assert.match(seenPrompts[0], /多文件夹项目范围/);
  assert.ok(seenPrompts[0].includes(dir2), '应向本地成员传递附加目录路径');
  assert.ok(seenPrompts[0].includes(focusFile), '应向本地成员传递焦点文件路径');
});

test('P1-06: 从任意历史消息处分支（Fork）新会话——重置底层会话隔离并自动续接分支前公开上下文（不含 memo）', async (t) => {
  const dir = mkDir('p1-fork-ws-');
  const dataDir = mkDir('p1-fork-data-');
  write(path.join(dataDir, 'connections.json'), catalog);
  const seenPrompts = [];
  const service = await listen({
    port: 0,
    dataDir,
    background: false,
    execute: async (ctx) => {
      seenPrompts.push({ member: ctx.member.id, session: ctx.member.session_id, text: ctx.text });
      ctx.bind({ session_id: 'sess-' + seenPrompts.length, driver: 'codex' });
      return { text: '收到并处理：' + ctx.text.slice(-20) };
    },
  });
  t.after(() => service.close());

  const orig = await service.invoke('create', { title: '原方案讨论', workspace: dir });
  const codex = orig.participants.find((p) => p.kind === 'codex');
  await service.invoke('context', { id: orig.thread_id, fields: { goal: '统一架构设计' } });
  await service.invoke('send', { id: orig.thread_id, target: codex.id, text: '第一轮公开需求 ALPHA', ignore_mention: true });
  await service.scheduler.settle(orig.thread_id);
  await service.invoke('send', { id: orig.thread_id, text: '绝密备忘_NEVER_IN_FORK_PROMPT', memo: true });
  await service.invoke('send', { id: orig.thread_id, target: codex.id, text: '第二轮后续需求 BETA', ignore_mention: true });
  await service.scheduler.settle(orig.thread_id);

  const origMsgs = await service.invoke('messages', { id: orig.thread_id });
  const firstReply = origMsgs.find((m) => m.sender !== 'user' && m.summary.includes('ALPHA'));
  assert.ok(firstReply, '应存在第一轮答复');

  // 从第一轮答复处分叉
  const forked = await service.invoke('fork', { id: orig.thread_id, message_id: firstReply.id });
  assert.notEqual(forked.thread_id, orig.thread_id);
  assert.equal(forked.forked_from.thread_id, orig.thread_id);
  assert.equal(forked.forked_from.message_id, firstReply.id);
  assert.ok(forked.participants.every((p) => !p.session_id), '分支会话所有成员底层 session_id 必须清零隔离');

  const forkedMsgs = await service.invoke('messages', { id: forked.thread_id });
  assert.equal(forkedMsgs.length, 2, '分叉会话应仅保留截断点及之前的 2 条消息');
  assert.ok(!forkedMsgs.some((m) => m.summary.includes('BETA')), '不应包含截断点之后的 BETA 消息');

  const forkedRoom = await service.invoke('room', { id: forked.thread_id });
  assert.equal(forkedRoom.context.goal, '统一架构设计', '分支应继承共享状态卡');

  // 在分支会话继续对话，应自动续接分支前公开上下文且绝不含备忘和 BETA
  const forkedCodex = forked.participants.find((p) => p.kind === 'codex');
  await service.invoke('send', { id: forked.thread_id, target: forkedCodex.id, text: '基于分支探索新思路 GAMMA', ignore_mention: true });
  await service.scheduler.settle(forked.thread_id);
  const lastCall = seenPrompts.at(-1);
  assert.equal(lastCall.session, '', '分支首轮必须以空 session_id 启动新底层会话');
  assert.match(lastCall.text, /分支前公开对话背景/);
  assert.match(lastCall.text, /ALPHA/);
  assert.ok(!lastCall.text.includes('BETA'));
  assert.ok(!lastCall.text.includes('绝密备忘_NEVER_IN_FORK_PROMPT'));
});

test('P1-07: 本地 Agent 搜索引擎按名匹配与受控环境变量安全边界', async (t) => {
  const dataDir = mkDir('p1-disc-data-');
  const service = await listen({
    port: 0,
    dataDir,
    background: false,
    execute: async () => ({ text: 'ok' }),
  });
  t.after(() => service.close());

  const list = await service.invoke('agent.discover', { query: 'deepseek', force: true });
  assert.ok(Array.isArray(list) && list.length >= 1, '搜索 deepseek 应返回 DeepSeek Harness 目录项');
  assert.ok(list.some((item) => item.id === 'deepseek-harness'), '应命中 deepseek-harness');

  const gemini = await service.invoke('agent.discover', { query: 'gemini', force: true });
  const geminiCli = gemini.find((item) => item.id === 'gemini-cli');
  assert.ok(geminiCli, '搜索 gemini 应命中 gemini-cli');
  if (geminiCli.detected) {
    assert.ok(!/AppData[\\/]Local[\\/]Google[\\/]Gemini[\\/]Gemini\.exe$/i.test(geminiCli.executable), '绝不能把 Google Gemini 桌面应用误识别为 Gemini CLI');
  }

  // 创建假的可执行文件测试受控环境变量校验（拒绝 NODE_OPTIONS 等高危 env）
  const fakeExe = path.join(dataDir, 'fake-acp-agent.exe');
  fs.writeFileSync(fakeExe, 'MZ');
  await assert.rejects(
    () => service.invoke('connection.save', {
      connection: { kind: 'acp', name: 'BadEnv', executable: fakeExe, args: [], env: { NODE_OPTIONS: '--inspect' } },
    }),
    /高风险环境变量/,
  );
  const okConn = await service.invoke('connection.save', {
    connection: { kind: 'acp', name: 'SafeAcp', executable: fakeExe, args: ['--profile', 'acp'], env: { ELECTRON_RUN_AS_NODE: '1' } },
  });
  assert.equal(okConn.env.ELECTRON_RUN_AS_NODE, '1');

  // 验证 npm .cmd shim 自动解析为真实 JS 入口脚本，且拒绝通用批处理 .cmd
  const npmDir = mkDir('p1-npm-shim-');
  const pkgBin = path.join(npmDir, 'node_modules', '@google', 'gemini-cli', 'dist', 'index.js');
  fs.mkdirSync(path.dirname(pkgBin), { recursive: true });
  fs.writeFileSync(pkgBin, 'console.log("ok");\n');
  const geminiCmd = path.join(npmDir, 'gemini.cmd');
  fs.writeFileSync(geminiCmd, '@ECHO off\r\nnode "%dp0%\\node_modules\\@google\\gemini-cli\\dist\\index.js" %*\r\n');
  const npmConn = await service.invoke('connection.save', {
    connection: { kind: 'acp', name: 'NpmGemini', executable: geminiCmd, args: ['--acp'] },
  });
  assert.equal(path.resolve(npmConn.executable).toLowerCase(), path.resolve(pkgBin).toLowerCase(), 'npm .cmd shim 应归一化为真实 JS 入口脚本');
  const badCmd = path.join(npmDir, 'evil.cmd');
  fs.writeFileSync(badCmd, '@echo off\r\nwhoami\r\n');
  await assert.rejects(
    () => service.invoke('connection.save', { connection: { kind: 'acp', name: 'BadCmd', executable: badCmd, args: [] } }),
    /不支持通用 \.cmd/,
  );
});

test('P1-08: 统一审批策略、单成员覆写、主页面审批载荷与本会话同类记忆放行', async (t) => {
  const dir = mkDir('p1-perm-ws-');
  const dataDir = mkDir('p1-perm-data-');
  write(path.join(dataDir, 'connections.json'), catalog);
  const seenApprovals = [];
  let askCalls = 0;
  const service = await listen({
    port: 0,
    dataDir,
    background: false,
    execute: async (ctx) => {
      seenApprovals.push({ member: ctx.member.name, approval: ctx.approval });
      if (ctx.text.includes('需要两次同命令授权')) {
        askCalls += 1;
        const ok1 = await ctx.ask({ type: 'permission', title: '允许执行命令？', command: 'npm test', scopeKey: 'codex:cmd:npm', canRemember: true });
        const ok2 = await ctx.ask({ type: 'permission', title: '允许执行命令？', command: 'npm run lint', scopeKey: 'codex:cmd:npm', canRemember: true });
        return { text: `两次审批结果=${ok1},${ok2}` };
      }
      return { text: '已执行' };
    },
  });
  t.after(() => service.close());

  const created = await service.invoke('create', { title: '权限联调', workspace: dir });
  const codex = created.participants.find((p) => p.kind === 'codex');
  const ag = created.participants.find((p) => p.kind === 'antigravity');

  // 1. 统一设置为工作区自动放行，并给 Codex 单独覆写为完全自主
  await service.invoke('patch', { id: created.thread_id, permission_mode: 'workspace-write', approval_policy: 'auto-edit' });
  await service.invoke('member', { id: created.thread_id, action: 'update', member_id: codex.id, approval_policy: 'full-auto' });

  await service.invoke('send', { id: created.thread_id, target: ag.id, text: '检查工作区', ignore_mention: true });
  await service.scheduler.settle(created.thread_id);
  await service.invoke('send', { id: created.thread_id, target: codex.id, text: '检查单测', ignore_mention: true });
  await service.scheduler.settle(created.thread_id);
  assert.equal(seenApprovals[0].approval, 'auto-edit');
  assert.equal(seenApprovals[1].approval, 'full-auto');

  // 2. 切回标准审批，验证 brief(task) 下发完整 request 载荷，且选择 remember=true 后同类第二次自动放行
  await service.invoke('patch', { id: created.thread_id, approval_policy: 'ask' });
  await service.invoke('member', { id: created.thread_id, action: 'update', member_id: codex.id, approval_policy: 'inherit' });
  await service.invoke('send', { id: created.thread_id, target: codex.id, text: '需要两次同命令授权', ignore_mention: true });

  // 等待主页面即可读取到的审批请求就绪
  let attentionTask = null;
  for (let i = 0; i < 40; i += 1) {
    const room = await service.invoke('room', { id: created.thread_id });
    attentionTask = room.runs[0]?.tasks?.find((tk) => tk.status === 'attention' && tk.request?.id);
    if (attentionTask) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.ok(attentionTask, 'run 摘要应直接携带审批 request 供主页面即时确认');
  assert.equal(attentionTask.request.canRemember, true);
  assert.equal(attentionTask.request.command, 'npm test');

  // 通过 answer 接口批准并记住本会话同类命令，第二次同 scopeKey 应自动放行无需再次阻塞
  await service.invoke('answer', {
    id: created.thread_id,
    task_id: attentionTask.id,
    request_id: attentionTask.request.id,
    allow: true,
    remember: true,
  });
  await service.scheduler.settle(created.thread_id);
  const msgs = await service.invoke('messages', { id: created.thread_id });
  assert.match(msgs.at(-1).summary, /两次审批结果=true,true/);
  assert.equal(askCalls, 1);
});

test('P1-09: 项目外文件默认拦截返回 external_file，经用户显式授权后可侧边只读预览，可执行文件仍拦截', async (t) => {
  const wsDir = mkDir('p1-ref-ws-');
  const outsideDir = mkDir('p1-ref-out-');
  const dataDir = mkDir('p1-ref-data-');
  const extJson = path.join(outsideDir, 'GeneralSettings.json');
  fs.writeFileSync(extJson, '{\n  "DisablePlugins": ["GameAccount"]\n}\n');
  const extPng = path.join(outsideDir, 'shot.png');
  fs.writeFileSync(extPng, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=', 'base64'));
  const extExe = path.join(outsideDir, 'evil.exe');
  fs.writeFileSync(extExe, 'MZ');

  const service = await listen({ port: 0, dataDir, background: false, execute: async () => ({ text: 'ok' }) });
  t.after(() => service.close());
  const created = await service.invoke('create', { title: '外联预览', workspace: wsDir });

  // 默认未授权访问外部 JSON 必须拦截并附带 external_file 元信息
  await assert.rejects(
    () => service.invoke('reference', { id: created.thread_id, ref: extJson }),
    (err) => err.code === 'external_file' && err.meta?.exists === true && err.meta?.blocked === false,
  );

  // 显式 allow_external=true 后允许只读读取 JSON 和图片
  const jsonRes = await service.invoke('reference', { id: created.thread_id, ref: extJson + '#L2', allow_external: true });
  assert.equal(jsonRes.scope, 'external');
  assert.equal(jsonRes.kind, 'code');
  assert.equal(jsonRes.line, 2);
  assert.match(jsonRes.text, /DisablePlugins/);

  const pngRes = await service.invoke('reference', { id: created.thread_id, ref: extPng, allow_external: true });
  assert.equal(pngRes.scope, 'external');
  assert.equal(pngRes.kind, 'image');
  assert.equal(pngRes.mime, 'image/png');
  assert.ok(pngRes.data.length > 10);

  // 即便显式 allow_external=true，可执行程序依然禁止预览
  await assert.rejects(
    () => service.invoke('reference', { id: created.thread_id, ref: extExe, allow_external: true }),
    /不可作为预览打开/,
  );
});

test('P1-10: 结构化胶囊引用与独立侧边追问（不污染主会话消息与轮次）', async (t) => {
  const dir = mkDir('p1-side-ws-');
  const dataDir = mkDir('p1-side-data-');
  write(path.join(dataDir, 'connections.json'), catalog);
  const seenCalls = [];
  const service = await listen({
    port: 0,
    dataDir,
    background: false,
    execute: async (ctx) => {
      seenCalls.push({ text: ctx.text, permission: ctx.permission, title: ctx.title });
      return { text: '已收到：' + ctx.text.slice(0, 60) };
    },
  });
  t.after(() => service.close());

  const created = await service.invoke('create', { title: '引用与追问', workspace: dir });
  const codex = created.participants.find((p) => p.kind === 'codex');

  // 1. 结构化引用发送
  await service.invoke('send', {
    id: created.thread_id,
    target: codex.id,
    text: '请按这个数值重新核算',
    quotes: [{ message_id: 'm-1', author: 'Codex', excerpt: '额外开销为 113 个 Token', comment: '重点核对这个基线' }],
    ignore_mention: true,
  });
  await service.scheduler.settle(created.thread_id);
  assert.match(seenCalls[0].text, /【引用片段】/);
  assert.match(seenCalls[0].text, /113 个 Token/);
  assert.match(seenCalls[0].text, /重点核对这个基线/);
  const msgsBeforeSide = await service.invoke('messages', { id: created.thread_id });
  assert.equal(msgsBeforeSide[0].quotes.length, 1);
  assert.equal(msgsBeforeSide[0].summary, '请按这个数值重新核算');

  // 2. 侧边独立追问（不增加主消息、不增加主 runs、Codex 自动走 read-only）
  const sideRes = await service.invoke('side.ask', {
    id: created.thread_id,
    member_id: codex.id,
    text: '这 113 个 Token 具体指什么？',
    selection: { message_id: 'm-1', author: 'Codex', excerpt: '按需模式的调度附加文本始终为 113 个 Token' },
  });
  assert.equal(sideRes.items.length, 2);
  assert.equal(seenCalls.at(-1).permission, 'read-only');
  assert.match(seenCalls.at(-1).text, /侧边快速追问/);
  assert.match(seenCalls.at(-1).text, /113 个 Token/);

  const msgsAfterSide = await service.invoke('messages', { id: created.thread_id });
  assert.equal(msgsAfterSide.length, msgsBeforeSide.length, '侧边提问绝不可污染主会话消息流');

  const cleared = await service.invoke('side.clear', { id: created.thread_id });
  assert.equal(cleared.items.length, 0);
});
