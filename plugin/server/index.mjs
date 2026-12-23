import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  registerAppTool,
  registerAppResource,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import { CollabStore } from './store.mjs';
import { isManagedWorker, recursionDepth } from '../../adapters/mcp-guard.mjs';
import { APP_VERSION } from '../../shared/version.mjs';
import {
  findCodexBinary,
  runCodexTask,
  runCodexReview,
  dispatchToAntigravity,
  openCodexDesktopThread,
  queueCodexFollowup,
  codexThreadUri,
  isValidUuid,
} from './runners.mjs';
import {
  getCodexHome,
  listCodexSessions,
  findCodexSessionByIdOrQuery,
} from './codex-watcher.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');
import {callService,connect} from '../../studio/bin/launch-studio.mjs';
const STUDIO_LAUNCHER=path.resolve(PLUGIN_ROOT,'../studio/bin/launch-studio.mjs');

async function invokeStudioLauncher(opts = {}) {
  if (!fs.existsSync(STUDIO_LAUNCHER)) {
    return { ok: false, note: `未找到独立窗口启动器：${STUDIO_LAUNCHER}` };
  }
  const mod = await import(pathToFileURL(STUDIO_LAUNCHER).href);
  return mod.launchStudio(opts);
}

function parseCliArgs(argv) {
  const result = {
    dataDir: path.resolve(PLUGIN_ROOT, '../data'),
    client: 'antigravity',
    codexHome: getCodexHome(),
    htmlPath: process.env.AGENT_COLLAB_UI_HTML || path.join(PLUGIN_ROOT, 'dist', 'chat.html'),
  };
  for (const arg of argv) {
    if (arg.startsWith('--data_dir=')) {
      result.dataDir = arg.slice('--data_dir='.length);
    } else if (arg.startsWith('--client=')) {
      result.client = arg.slice('--client='.length);
    } else if (arg.startsWith('--codex_home=')) {
      result.codexHome = arg.slice('--codex_home='.length);
    } else if (arg.startsWith('--html=')) {
      result.htmlPath = arg.slice('--html='.length);
    }
  }
  return result;
}

const cli = parseCliArgs(process.argv.slice(2));
const store = new CollabStore(cli.dataDir);
const watchManager = {checkAll:args=>callService(cli.dataDir,'watch.checkReport',args,'mcp')};

// P0：防受管理子进程递归派单 + 后台忙碌仲裁 + 长任务异步回执注册表
const asyncJobs = new Map();
const localClaims = new Set();

function guardNoRecursion() {
  if (isManagedWorker()) {
    return {
      isError: true,
      content: [{ type: 'text', text: '当前运行在受管理的子 Agent 会话中，禁止递归调用协作室派单工具。' }],
    };
  }
  return null;
}

async function claimThreadExecution(threadId, title = '') {
  if (localClaims.has(threadId)) {
    throw new Error('该会话已有正在执行的协作任务，请等待完成或查询进度');
  }
  let claimId = '';
  try {
    const res = await callService(
      cli.dataDir,
      'mcp.claim',
      { id: threadId, owner: `mcp:${cli.client}`, title, recursion_depth: recursionDepth() },
      'mcp',
    );
    claimId = res.claim_id || '';
  } catch (e) {
    if (/正在执行|禁止递归/.test(e.message)) throw e;
    // 后台服务未启动时降级使用进程内本地互斥
  }
  localClaims.add(threadId);
  return { claimId };
}

async function releaseThreadExecution(threadId, claimId = '') {
  localClaims.delete(threadId);
  if (!claimId) return;
  try {
    await callService(cli.dataDir, 'mcp.release', { id: threadId, claim_id: claimId }, 'mcp');
  } catch {
    // 忽略后台释放失败
  }
}

function registerAsyncJob(entry) {
  asyncJobs.set(entry.job_id, entry);
  if (asyncJobs.size > 64) {
    for (const [k, v] of asyncJobs) {
      if (v.status !== 'running') {
        asyncJobs.delete(k);
        if (asyncJobs.size <= 64) break;
      }
    }
  }
  return entry;
}
async function trackingThread(thread_id,session,followup_prompt) {
  // A watch is an observation. Neither the current project nor a participant binding may be replaced.
  const current=thread_id&&store.getThread(thread_id);
  if(thread_id&&!current) throw new Error('找不到需要跟踪的会话');
  const thread=current||store.upsertThread({title:'跟踪 Codex：'+session.title,workspace:session.cwd,lead:'antigravity',status:'idle'});
  if(!current) store.updateContext(thread.thread_id,{goal:'跟踪 Codex 任务「'+session.title+'」，完成后交给 Antigravity：'+followup_prompt});
  await connect(cli.dataDir);
  return thread;
}

// 若运行在 Antigravity 宿主内，自动刷新本地语言服务器连接信息供 Codex 侧反向唤醒
if (process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN) {
  store.saveAntigravityRuntime({
    lsAddress: process.env.ANTIGRAVITY_LS_ADDRESS,
    csrfToken: process.env.ANTIGRAVITY_CSRF_TOKEN,
    projectId: process.env.ANTIGRAVITY_PROJECT_ID || '',
  });
}

const APP_URI = 'ui://agent-collab/chat.html';

const server = new McpServer({
  name: 'agent-collab',
  version: APP_VERSION,
});

// 注册单文件 MCP App UI 资源（每次打开实时从磁盘读取，便于快速迭代）
registerAppResource(
  server,
  '榫合 | Tenmor',
  APP_URI,
  {
    description: '多 Agent 协作可视化聊天窗口',
    mimeType: RESOURCE_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    let html = '';
    try {
      html = fs.readFileSync(cli.htmlPath, 'utf8');
    } catch {
      html = `<!doctype html><html><body style="font-family:sans-serif;padding:16px"><h3>榫合 | Tenmor UI 尚未构建</h3><p>缺少文件：${cli.htmlPath}</p></body></html>`;
    }
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
        },
      ],
    };
  },
);

// 1. 打开/刷新侧边栏「Agent 协作室」（所有参数均可选，适配 aux_pane 和 global 入口）
registerAppTool(
  server,
  'collab_open_chat',
  {
    title: '榫合 | Tenmor',
    description:
      '打开或刷新 多 Agent 协作聊天室面板，查看所有任务链、对话式工作摘要、共享状态卡和待承接派单。不消耗大模型额度。',
    inputSchema: {
      thread_id: z.string().optional().describe('可选：指定要聚焦查看的协作任务链 ID'),
      include_archived: z.boolean().optional().describe('可选：是否包含已归档任务链'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '榫合 | Tenmor', hideFloatingComposer: true },
          { type: 'global', title: '榫合 | Tenmor' },
        ],
      },
    },
  },
  async (args = {}) => {
    const snapshot = store.getModelSafeSnapshot(args.thread_id || '', {
      includeArchived: Boolean(args.include_archived),
    });
    const active = snapshot.active_thread;
    const summaryText = active
      ? `已打开榫合 | Tenmor（Agent 协作室）。当前任务链：${active.title}（ID: ${active.thread_id}，主控: ${active.lead}，状态: ${active.status}，共 ${snapshot.messages.length} 条公开记录）。`
      : '已打开榫合 | Tenmor（Agent 协作室）。当前暂无历史协作任务链。';
    return {
      content: [{ type: 'text', text: summaryText }],
      structuredContent: snapshot,
    };
  },
);

// 2. 仅限前端 UI 调用的轮询与交互工具（对模型隐藏，0 模型上下文占用）
server.registerTool(
  'collab_ui_state',
  {
    title: '拉取协作室状态（仅 UI）',
    description: '供协作室前端实时轮询读取本地状态快照，纯文件读取，零模型额度消耗。',
    inputSchema: {
      thread_id: z.string().optional(),
      include_archived: z.boolean().optional(),
      include_codex_sessions: z.boolean().optional(),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async (args = {}) => {
    const snapshot = store.getDashboardSnapshot(args.thread_id || '', {
      includeArchived: Boolean(args.include_archived),
    });
    if (args.include_codex_sessions) {
      snapshot.codex_sessions = listCodexSessions({ limit: 20, codexHome: cli.codexHome });
    }
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: snapshot,
    };
  },
);

server.registerTool(
  'collab_ui_action',
  {
    title: '协作室前端操作（仅 UI）',
    description: '供前端 UI 执行创建/归档任务链、记录人工备忘、标记承接状态或启停 Codex 任务跟踪。',
    inputSchema: {
      action: z.enum([
        'create_thread',
        'archive_thread',
        'unarchive_thread',
        'add_user_note',
        'mark_accepted',
        'watch_codex',
        'cancel_watch',
        'check_watch_now',
        'open_in_codex',
        'followup_codex',
        'open_studio',
      ]),
      thread_id: z.string().optional(),
      title: z.string().optional(),
      workspace: z.string().optional(),
      note: z.string().optional(),
      mode: z.enum(['default', 'negotiated']).optional(),
      lead: z.enum(['antigravity', 'codex']).optional(),
      codex_session_id: z.string().optional(),
      followup_prompt: z.string().optional(),
      watch_id: z.string().optional(),
      trigger_if_already_completed: z.boolean().optional(),
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  async (args) => {
    let targetId = args.thread_id || '';
    let actionMessage = 'ok';
    if (args.action === 'create_thread') {
      const t = store.upsertThread({
        thread_id: args.thread_id,
        title: args.title || '新建协作任务',
        workspace: args.workspace || '',
        mode: args.mode || 'default',
        lead: args.lead || 'antigravity',
        status: 'active',
      });
      targetId = t.thread_id;
      store.appendMessage(targetId, {
        sender: 'system',
        role: 'system',
        kind: 'note',
        title: '创建任务链',
        summary: `已创建任务链「${t.title}」（模式：${t.mode === 'negotiated' ? '自由协商' : '默认分工'}，当前主控：${t.lead}）。`,
      });
    } else if (args.action === 'archive_thread' && targetId) {
      store.upsertThread({ thread_id: targetId, archived: true });
    } else if (args.action === 'unarchive_thread' && targetId) {
      store.upsertThread({ thread_id: targetId, archived: false });
    } else if (args.action === 'add_user_note' && targetId && args.note) {
      store.appendMessage(targetId, {
        sender: 'user',
        role: 'user',
        kind: 'note',
        title: '用户补充指令',
        summary: args.note,
      });
    } else if (args.action === 'mark_accepted' && targetId) {
      store.upsertThread({
        thread_id: targetId,
        status: 'active',
        pending_for_antigravity: null,
      });
      store.appendMessage(targetId, {
        sender: 'antigravity',
        role: 'worker',
        kind: 'note',
        title: '已承接任务',
        summary: '用户已从协作室触发 Antigravity 承接该待处理任务。',
      });
    } else if (args.action === 'watch_codex' && args.codex_session_id && args.followup_prompt) {
      const session = findCodexSessionByIdOrQuery(args.codex_session_id, { codexHome: cli.codexHome });
      if (session && session.rollout_path) {
        const t=await trackingThread(targetId,session,args.followup_prompt);
        targetId=t.thread_id;
        const watch = store.upsertWatch({
          codex_session_id: session.id,
          codex_title: session.title,
          rollout_path: session.rollout_path,
          cwd: session.cwd,
          thread_id: targetId,
          baseline_turn_id: session.last_complete_turn_id || '',
          trigger_if_already_completed: Boolean(args.trigger_if_already_completed),
          followup_prompt: args.followup_prompt,
          status: 'watching',
          last_codex_state: session.rate_limited ? 'waiting_quota_reset' : session.state,
        });
        store.appendMessage(targetId, {
          sender: 'system',
          role: 'system',
          kind: 'note',
          session_id: session.id,
          title: '已开启零额度任务跟踪',
          summary: `正在跟踪 Codex 现有任务「${session.title}」（当前状态：${session.state}）。完成后将自动交棒给 Antigravity：${args.followup_prompt}`,
          status: 'ok',
        });
        if (args.trigger_if_already_completed) {
          await watchManager.checkAll({ watchId: watch.watch_id, dryRun: false });
        }
        actionMessage = `已开始跟踪 ${session.title}`;
      } else {
        actionMessage = '未找到对应的 Codex 会话记录';
      }
    } else if (args.action === 'cancel_watch' && args.watch_id) {
      store.upsertWatch({ watch_id: args.watch_id, status: 'cancelled' });
      actionMessage = '已取消跟踪';
    } else if (args.action === 'check_watch_now') {
      await watchManager.checkAll({ watchId: args.watch_id || '', dryRun: false });
      actionMessage = '已完成状态检查';
    } else if (args.action === 'open_in_codex') {
      const targetSid =
        args.codex_session_id || (targetId ? store.getThread(targetId)?.codex_session_id || '' : '');
      const opened = openCodexDesktopThread(targetSid);
      actionMessage = opened.opened
        ? `已在 Codex 桌面端打开会话 ${targetSid.slice(0, 8)}`
        : opened.error || '未能打开 Codex 桌面端会话';
    } else if (args.action === 'followup_codex' && args.note) {
      const t = targetId ? store.getThread(targetId) : null;
      const targetSid = args.codex_session_id || t?.codex_session_id || '';
      if (!isValidUuid(targetSid)) {
        actionMessage = '当前任务链尚未绑定有效的 Codex 会话 ID';
      } else {
        const qRes = await queueCodexFollowup({
          sessionId: targetSid,
          message: args.note,
          cwd: t?.workspace || args.workspace || '',
        });
        if (qRes.ok) {
          if (targetId) {
            store.upsertThread({ thread_id: targetId, status: 'running' });
            store.appendMessage(targetId, {
              sender: 'user',
              role: 'user',
              kind: 'note',
              session_id: targetSid,
              title: '向 Codex 会话补充要求',
              summary: args.note,
              status: 'ok',
            });
          }
          actionMessage = `已投递补充要求到 Codex 会话 ${targetSid.slice(0, 8)}`;
        } else {
          actionMessage = `投递补充要求失败：${qRes.error}`;
        }
      }
    } else if (args.action === 'open_studio') {
      const launched = await invokeStudioLauncher({
        sessionId: targetId || undefined,
        dataDir: cli.dataDir,
      });
      actionMessage = launched.note || (launched.ok ? '已唤起独立窗口' : '唤起独立窗口失败');
    }

    const snapshot = store.getDashboardSnapshot(targetId);
    snapshot.codex_sessions = listCodexSessions({ limit: 20, codexHome: cli.codexHome });
    return {
      content: [{ type: 'text', text: actionMessage }],
      structuredContent: snapshot,
    };
  },
);

// 3. 共享状态卡与任务链查询（跨会话、跨 Agent 关联信息核心工具）
server.registerTool(
  'collab_context',
  {
    title: '读写跨 Agent 共享状态卡',
    description:
      '查询或增量更新跨会话/跨 Agent 的精简共享状态卡（目标、已定决策、接口契约、已改文件、已知坑点、待办）。用于关联任务间无损衔接，避免重复扫全库。',
    inputSchema: {
      action: z.enum(['get', 'update', 'list_threads']).describe('get 读取状态卡；update 增量更新；list_threads 列出所有任务链'),
      thread_id: z.string().optional().describe('任务链 ID；update 时若不存在会自动创建'),
      title: z.string().optional().describe('新建或更新任务链标题'),
      workspace: z.string().optional().describe('项目工作目录绝对路径'),
      mode: z.enum(['default', 'negotiated']).optional().describe('分工模式：default 默认 | negotiated 自由协商'),
      lead: z.enum(['antigravity', 'codex']).optional().describe('当前主控方'),
      status: z.string().optional().describe('任务状态：active | negotiating | running | waiting_review | done | blocked'),
      antigravity_model: z.string().optional(),
      codex_model: z.string().optional(),
      goal: z.string().optional().describe('核心目标与硬约束（精简）'),
      decisions: z.array(z.string()).optional().describe('已定关键决策列表'),
      contracts: z.array(z.string()).optional().describe('接口/数据契约列表'),
      modified_files: z.array(z.string()).optional().describe('已改文件路径列表'),
      known_pitfalls: z.array(z.string()).optional().describe('已排查出的坑点/事实（防止下游重复排查）'),
      todos: z.array(z.string()).optional().describe('待办事项列表'),
      replace: z.boolean().optional().describe('为 true 时替换数组字段而非追加'),
    },
  },
  async (args) => {
    if (args.action === 'list_threads') {
      const threads = store.listThreads();
      const lines = threads.map(
        (t) =>
          `- [${t.thread_id}] ${t.title} | Lead=${t.lead} | Mode=${t.mode} | Status=${t.status} | CodexSession=${t.codex_session_id || '无'}`,
      );
      return {
        content: [
          {
            type: 'text',
            text: lines.length ? `当前活跃协作任务链：\n${lines.join('\n')}` : '当前没有活跃的协作任务链。',
          },
        ],
        structuredContent: { threads },
      };
    }

    if (args.action === 'get') {
      const id = args.thread_id || store.listThreads()[0]?.thread_id || '';
      if (!id) {
        return { content: [{ type: 'text', text: '未找到任何协作任务链，请先创建一个新任务链。' }] };
      }
      const thread = store.getThread(id);
      const context = store.getContext(id);
      const recent = store.getMessages(id, { limit: 6, includeMemo: false }).map((m) => `[${m.sender}/${m.kind}] ${m.title}: ${m.summary.slice(0, 160)}`);
      const text = [
        `任务链：${thread?.title || id} (ID: ${id})`,
        `模式：${thread?.mode || 'default'} | 主控：${thread?.lead || 'antigravity'} | 状态：${thread?.status || 'active'}`,
        `模型：Antigravity=${thread?.antigravity_model || '默认'} / Codex=${thread?.codex_model || '默认'}`,
        `关联 Codex Session：${thread?.codex_session_id || '尚未创建'}`,
        `核心目标：${context.goal || '未填写'}`,
        context.decisions.length ? `已定决策：\n- ${context.decisions.join('\n- ')}` : '',
        context.contracts.length ? `接口契约：\n- ${context.contracts.join('\n- ')}` : '',
        context.modified_files.length ? `已改文件：${context.modified_files.join(', ')}` : '',
        context.known_pitfalls.length ? `已知事实/坑点：\n- ${context.known_pitfalls.join('\n- ')}` : '',
        context.todos.length ? `待办：\n- ${context.todos.join('\n- ')}` : '',
        recent.length ? `最近记录：\n${recent.join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      return {
        content: [{ type: 'text', text }],
        structuredContent: { thread, context },
      };
    }

    // update
    const thread = store.upsertThread({
      thread_id: args.thread_id,
      title: args.title,
      workspace: args.workspace,
      mode: args.mode,
      lead: args.lead,
      status: args.status,
      antigravity_model: args.antigravity_model,
      codex_model: args.codex_model,
    });
    const context = store.updateContext(
      thread.thread_id,
      {
        goal: args.goal,
        decisions: args.decisions,
        contracts: args.contracts,
        modified_files: args.modified_files,
        known_pitfalls: args.known_pitfalls,
        todos: args.todos,
      },
      { replace: Boolean(args.replace) },
    );
    return {
      content: [{ type: 'text', text: `已更新任务链 ${thread.thread_id}（「${thread.title}」）的共享状态卡。` }],
      structuredContent: { thread, context },
    };
  },
);

// 4. 单次邀请 Codex 提供分工建议，用户变更需求或成员反馈受阻后可以重新协商。
registerAppTool(
  server,
  'collab_negotiate',
  {
    title: '协商任务分工',
    description:
      '请 Codex 只读分析任务依赖、成员能力、分工和验收依据。需求或证据有变化时可再次协商。已有分工只作参考。',
    inputSchema: {
      thread_id: z.string().optional().describe('任务链 ID（省略则新建）'),
      title: z.string().describe('任务标题'),
      workspace: z.string().describe('项目工作目录绝对路径'),
      task_brief: z.string().describe('极简任务卡：目标、核心约束、项目结构概要'),
      antigravity_model: z.string().optional().describe('当前 Antigravity 所用模型名（用于让双方结合能力协商）'),
      codex_model: z.string().optional().describe('可选：指定 Codex 模型（留空则走 Codex 默认模型）'),
      codex_reasoning: z.enum(['low', 'medium', 'high', 'xhigh']).optional().describe('可选推理强度，未指定时由 Codex 决定'),
      dry_run: z.boolean().optional().describe('仅校验与记录，不实际发起 Codex 模型调用'),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
    },
  },
  async (args) => {
    const existing = args.thread_id ? store.getThread(args.thread_id) : null;
    if (existing?.status==='negotiating') {
      return {isError:true,content:[{type:'text',text:'该任务正在协商，请等待本次结果。'}]};
    }

    const thread = store.upsertThread({
      thread_id: args.thread_id,
      title: args.title,
      workspace: args.workspace,
      mode: 'negotiated',
      status: 'negotiating',
      antigravity_model: args.antigravity_model || '默认模型',
      codex_model: args.codex_model || '默认模型',
      codex_reasoning: args.codex_reasoning || '默认',
    });

    store.updateContext(thread.thread_id, { goal: args.task_brief });
    store.appendMessage(thread.thread_id, {
      sender: 'antigravity',
      role: 'lead',
      kind: 'negotiate',
      model: thread.antigravity_model,
      title: '发起分工协商',
      summary: args.task_brief,
      status: 'ok',
    });

    const negotiationPrompt = [
      '只读建议如何分工，指出任务依赖、交接产物、约束冲突和验证依据。不执行任务。',
      `Antigravity (${thread.antigravity_model}) · Codex (${thread.codex_model})`,
      args.title===args.task_brief?'':args.title,
      args.task_brief,
    ].join('\n');

    const res = await runCodexTask({
      prompt: negotiationPrompt,
      cwd: args.workspace,
      model: args.codex_model || '',
      reasoningEffort: args.codex_reasoning || '',
      sandbox: 'read-only',
      approveForMe: false,
      ephemeral: true,
      dryRun: Boolean(args.dry_run),
    });

    store.upsertThread({
      thread_id: thread.thread_id,
      status: res.ok ? 'active' : 'blocked',
      negotiation_rounds: (thread.negotiation_rounds || 0) + (args.dry_run ? 0 : 1),
    });

    store.appendMessage(thread.thread_id, {
      sender: 'codex',
      role: 'worker',
      kind: 'negotiate',
      model: thread.codex_model,
      reasoning_effort: args.codex_reasoning || '默认',
      duration_ms: res.durationMs,
      title: res.ok ? 'Codex 分工建议' : '协商阶段遇阻',
      summary: res.ok ? res.summary : res.error,
      status: res.ok ? 'ok' : 'error',
    });

    const snapshot = store.getDashboardSnapshot(thread.thread_id);
    return {
      content: [
        {
          type: 'text',
          text: res.ok
            ? `单轮协商完成（任务链 ${thread.thread_id}）：\n${res.summary}`
            : `单轮协商失败（任务链 ${thread.thread_id}）：${res.error}`,
        },
      ],
      structuredContent: snapshot,
    };
  },
);

// 5. Antigravity 向 Codex 派单（支持新建/关联复用 session_id、指定模型与推理强度、可选 worktree、跟踪返工）
registerAppTool(
  server,
  'collab_dispatch_codex',
  {
    title: '派单给 Codex 执行/返工',
    description:
      '将编码、修复或调研任务派发给本机 Codex。默认复用关联任务的会话并同步摘要，返工时说明未通过的验收项及新证据。',
    inputSchema: {
      thread_id: z.string().optional().describe('协作任务链 ID；关联任务传同一 thread_id 自动复用 Codex 会话上下文'),
      title: z.string().optional().describe('本轮子任务标题（显示在聊天室气泡顶部）'),
      workspace: z.string().describe('目标项目工作目录绝对路径'),
      objective: z.string().describe('用户的原始核心目标与硬约束（严禁二手失真省略）'),
      files: z.array(z.string()).optional().describe('关键源码文件路径列表（让 Codex 直接读源码）'),
      constraints: z.string().optional().describe('允许修改与禁止触碰的边界说明'),
      acceptance: z.string().optional().describe('验收标准与 Codex 交卷前需自跑的验证命令'),
      reuse_session: z.boolean().optional().describe('默认 true：若该任务链已有 codex_session_id 则自动 resume 复用'),
      force_new_session: z.boolean().optional().describe('为 true 时强制开启全新 Codex 会话（无关新主题或上下文过长止损）'),
      is_rework: z.boolean().optional().describe('是否为验收后根据具体问题发起的返工'),
      model: z.string().optional().describe('可选：指定 Codex 模型（留空则走 ~/.codex/config.toml 默认模型）'),
      reasoning_effort: z.enum(['low', 'medium', 'high', 'xhigh']).optional().describe('可选：指定推理深度'),
      sandbox: z.enum(['workspace-write', 'read-only']).optional().describe('沿用会话权限。可选 read-only 进一步限制写入。'),
      use_worktree: z.boolean().optional().describe('可选：启用 --worktree 独立 Git 工作树防冲突'),
      ephemeral: z.boolean().optional().describe('可选：一次性任务不持久化 Codex 会话'),
      open_in_desktop: z.boolean().optional().describe('默认停留在协作室，仅用户明确要求时打开原会话'),
      antigravity_model: z.string().optional().describe('可选：标注发起方 Antigravity 当前所用模型'),
      wait_ms: z.number().int().min(0).max(90000).optional().describe('同步等待上限毫秒数（默认 60000，上限 90000）；超时后自动转为异步任务返回查询句柄，后台继续执行'),
      dry_run: z.boolean().optional().describe('为 true 时仅拼装命令与记录演示，不实际消耗 Codex 额度'),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
    },
  },
  async (args) => {
    const blocked = guardNoRecursion();
    if (blocked) return blocked;
    const existing = args.thread_id ? store.getThread(args.thread_id) : null;
    const policy = existing?.permission_mode || existing?.team_config?.permission_mode || 'workspace-write';
    const sandbox = policy==='read-only' ? 'read-only' : args.sandbox || 'workspace-write';
    const isolated = policy==='worktree'||Boolean(args.use_worktree);
    const resume = !args.force_new_session && args.reuse_session!==false && existing?.codex_session_id;
    const prior = resume && existing.participants?.find(p=>p.kind==='codex'&&p.session_id===resume);
    if(!['workspace-write','read-only','worktree'].includes(policy) ||
       (isolated && sandbox==='read-only') ||
       (resume && (isolated !== !!prior?.isolated || isolated && prior?.driver!=='cli'))){
      return {isError:true,content:[{type:'text',text:'无法在原上下文中保证所选权限，请从协作室选择匹配的成员或新建独立会话。'}]};
    }
    if (args.is_rework && existing?.status==='running') {
      return {isError:true,content:[{type:'text',text:'原任务仍在执行，请先在活动中补充要求。'}]};
    }

    const previewThreadId = args.thread_id || '';
    let claim = { claimId: '' };
    if (!args.dry_run && previewThreadId) {
      try {
        claim = await claimThreadExecution(previewThreadId, args.title || existing?.title || 'Codex 编码任务');
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: e.message }] };
      }
    }

    const thread = store.upsertThread({
      thread_id: args.thread_id,
      title: args.title || existing?.title || 'Codex 编码任务',
      workspace: args.workspace,
      status: args.dry_run ? (existing?.status || 'active') : 'running',
      antigravity_model: args.antigravity_model || existing?.antigravity_model || '默认模型',
      codex_model: args.model || existing?.codex_model || '默认模型',
      codex_reasoning: args.reasoning_effort || existing?.codex_reasoning || '默认',
      rework_rounds: (existing?.rework_rounds || 0) + (args.is_rework && !args.dry_run ? 1 : 0),
    });

    if (!args.dry_run && !previewThreadId) {
      try {
        claim = await claimThreadExecution(thread.thread_id, thread.title);
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: e.message }] };
      }
    }

    const ctx = store.getContext(thread.thread_id);
    if (!ctx.goal) {
      store.updateContext(thread.thread_id, { goal: args.objective });
    }

    const shouldReuse = args.force_new_session ? false : args.reuse_session !== false;
    const targetSessionId = shouldReuse ? thread.codex_session_id || '' : '';

    const taskLabel = args.title || (args.is_rework ? `第 ${thread.rework_rounds} 轮返工` : thread.title || '派发实现任务');
    const dispatchSummary = [
      args.objective,
      args.constraints ? `边界约束：${args.constraints}` : '',
      args.acceptance ? `验收标准：${args.acceptance}` : '',
      targetSessionId ? `（关联任务复用原会话 ${targetSessionId.slice(0, 8)}）` : '（自动在 Codex 桌面端新建独立会话）',
    ]
      .filter(Boolean)
      .join('\n');

    store.appendMessage(thread.thread_id, {
      sender: 'antigravity',
      role: thread.lead === 'antigravity' ? 'lead' : 'worker',
      kind: args.is_rework ? 'rework' : 'dispatch',
      model: thread.antigravity_model,
      session_id: targetSessionId,
      title: taskLabel,
      summary: dispatchSummary,
      files: args.files || [],
      status: 'ok',
    });

    // 初始化实时进度条（面板 2s 自动刷新即可实时看到执行步骤）
    store.updateLiveRun(thread.thread_id, {
      active: !args.dry_run,
      task_title: taskLabel,
      phase: targetSessionId ? '正在恢复关联会话' : '正在创建独立会话',
      detail: args.workspace,
      session_id: targetSessionId,
      desktop_uri: codexThreadUri(targetSessionId),
      started_at: new Date().toISOString(),
      step: {
        phase: '已派发任务',
        detail: taskLabel,
        itemType: 'dispatch',
      },
    });

    // 拼装无损、精简、防废话的 Codex 派单 Prompt（含共享状态卡关键增量）
    const contextBlock = [
      ctx.decisions.length ? `已定决策：${ctx.decisions.join('；')}` : '',
      ctx.contracts.length ? `接口契约：${ctx.contracts.join('；')}` : '',
      ctx.known_pitfalls.length ? `已知事实/坑点（勿重复排查）：${ctx.known_pitfalls.join('；')}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const codexPrompt = [
      `【任务：${taskLabel}】`,
      `核心目标与硬约束：\n${args.objective}`,
      args.files?.length ? `请直接阅读以下关键源码文件：\n- ${args.files.join('\n- ')}` : '',
      contextBlock ? `共享状态卡（前序已确认事实，直接复用勿重扫全库）：\n${contextBlock}` : '',
      args.constraints ? `修改边界：\n${args.constraints}` : '',
      args.acceptance ? `验收与自检要求：\n${args.acceptance}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const jobId = `job-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}`;
    const jobEntry = registerAsyncJob({
      job_id: jobId,
      thread_id: thread.thread_id,
      title: taskLabel,
      status: 'running',
      codex_session_id: targetSessionId,
      started_at: new Date().toISOString(),
      ended_at: '',
      reply_text: '',
      result: null,
      done: null,
    });

    const executeJob = async () => {
      try {
        const res = await runCodexTask({
          prompt: codexPrompt,
          cwd: args.workspace,
          sessionId: targetSessionId,
          taskTitle: taskLabel,
          openInDesktop: args.open_in_desktop === true,
          model: args.model || '',
          reasoningEffort: args.reasoning_effort || '',
          sandbox,
          approveForMe: false,
          useWorktree: isolated && !targetSessionId,
          ephemeral: Boolean(args.ephemeral),
          dryRun: Boolean(args.dry_run),
          onSessionStarted: (sid, uri) => {
            jobEntry.codex_session_id = sid;
            store.updateLiveRun(thread.thread_id, {
              active: true,
              phase: '已在 Codex 桌面端打开独立会话',
              detail: `会话 ${sid.slice(0, 8)} · ${taskLabel}`,
              session_id: sid,
              desktop_uri: uri,
              step: {
                phase: '会话已就绪',
                detail: `已在桌面端打开会话 ${sid.slice(0, 8)}`,
                itemType: 'thread',
              },
            });
          },
          onProgress: (p) => {
            if (p.sessionId) jobEntry.codex_session_id = p.sessionId;
            store.updateLiveRun(thread.thread_id, {
              active: true,
              phase: p.phase,
              detail: p.detail,
              session_id: p.sessionId || targetSessionId,
              step: {
                phase: p.phase,
                detail: p.detail,
                itemType: p.itemType,
              },
            });
          },
        });

        const newSessionId = res.sessionId || targetSessionId;
        jobEntry.codex_session_id = newSessionId;
        store.updateLiveRun(thread.thread_id, {
          active: false,
          phase: res.ok ? '执行完成' : res.rateLimited ? '等待额度恢复' : '执行受阻',
          detail: res.ok
            ? `耗时 ${(res.durationMs / 1000).toFixed(1)}s${res.files.length ? ` · 改动 ${res.files.length} 个文件` : ''}`
            : res.error,
          session_id: newSessionId,
          desktop_uri: res.desktopUri || codexThreadUri(newSessionId),
          step: {
            phase: res.ok ? '已完成' : res.rateLimited ? '额度暂停' : '执行受阻',
            detail: res.ok ? '已同步最终摘要与工作区变更' : res.error,
            itemType: res.ok ? 'turn' : 'error',
          },
        });

        store.upsertThread({
          thread_id: thread.thread_id,
          codex_session_id: args.ephemeral ? thread.codex_session_id : newSessionId,
          status: res.ok ? 'waiting_review' : res.rateLimited ? 'waiting_quota' : 'blocked',
        });

        if (res.files.length > 0) {
          store.updateContext(thread.thread_id, { modified_files: res.files });
        }

        // 非 dryRun 且为持久化会话时，自动挂载 sync_only 监听：你在 Codex 桌面端继续补充要求后自动同步结果回协作室
        if (!args.dry_run && !args.ephemeral && isValidUuid(newSessionId)) {
          try {
            const sessionMeta = findCodexSessionByIdOrQuery(newSessionId, { codexHome: cli.codexHome });
            if (sessionMeta?.rollout_path) {
              const existingSync = store
                .listWatches({ onlyActive: true })
                .find((w) => w.codex_session_id === newSessionId && w.mode === 'sync_only');
              store.upsertWatch({
                watch_id: existingSync?.watch_id,
                codex_session_id: newSessionId,
                codex_title: taskLabel,
                rollout_path: sessionMeta.rollout_path,
                cwd: args.workspace,
                thread_id: thread.thread_id,
                baseline_turn_id: sessionMeta.last_complete_turn_id || '',
                trigger_if_already_completed: false,
                followup_prompt: '',
                mode: 'sync_only',
                status: 'watching',
                last_codex_state: sessionMeta.state,
              });
            }
          } catch {
            // 挂载桌面同步失败不影响主流程
          }
        }

        store.appendMessage(thread.thread_id, {
          sender: 'codex',
          role: thread.lead === 'codex' ? 'lead' : 'worker',
          kind: res.ok ? 'summary' : 'blocked',
          model: args.model || thread.codex_model,
          reasoning_effort: args.reasoning_effort || thread.codex_reasoning,
          duration_ms: res.durationMs,
          session_id: newSessionId,
          title: res.ok ? `Codex 交卷：${taskLabel}` : res.rateLimited ? 'Codex 额度/限流暂停' : 'Codex 执行受阻',
          summary: res.ok ? res.summary : `${res.error}${res.summary ? `\n\n部分输出：${res.summary}` : ''}`,
          files: res.files,
          verification: res.diffStat ? `Git 变更统计：\n${res.diffStat}` : '',
          next_step: res.ok ? '请主控方查看 git diff 并执行本地验收。' : '请检查报错或等待额度恢复后通过同一 session_id 续跑。',
          status: res.ok ? 'ok' : res.rateLimited ? 'warning' : 'error',
        });

        const modelReply = res.ok
          ? [
              `Codex 已完成（任务链: ${thread.thread_id}，Codex Session: ${newSessionId || 'ephemeral'}，耗时: ${(res.durationMs / 1000).toFixed(1)}s）。`,
              `成员原文：\n${res.summary}`,
              res.files.length ? `工作区变更文件：${res.files.join(', ')}` : '',
              res.diffStat ? `Diff 统计：\n${res.diffStat}` : '',
            ]
              .filter(Boolean)
              .join('\n\n')
          : `Codex 执行未完成（任务链: ${thread.thread_id}，Session: ${newSessionId || '无'}）：${res.error}`;

        jobEntry.status = res.ok ? 'completed' : res.rateLimited ? 'quota' : 'failed';
        jobEntry.ended_at = new Date().toISOString();
        jobEntry.reply_text = modelReply;
        jobEntry.result = res;
        return jobEntry;
      } catch (err) {
        jobEntry.status = 'failed';
        jobEntry.ended_at = new Date().toISOString();
        jobEntry.reply_text = `Codex 执行异常（任务链: ${thread.thread_id}）：${err.message}`;
        store.upsertThread({ thread_id: thread.thread_id, status: 'blocked' });
        return jobEntry;
      } finally {
        if (!args.dry_run) await releaseThreadExecution(thread.thread_id, claim.claimId);
      }
    };

    jobEntry.done = executeJob();
    const waitLimit = args.dry_run ? 60000 : Math.min(90000, Math.max(0, Number(args.wait_ms ?? 60000)));
    let timer;
    const finished = await Promise.race([
      jobEntry.done.then(() => true),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), waitLimit);
        timer.unref?.();
      }),
    ]);
    clearTimeout(timer);

    const snapshot = store.getModelSafeSnapshot(thread.thread_id);
    if (!finished) {
      return {
        content: [
          {
            type: 'text',
            text: `任务仍在后台执行（已等待 ${(waitLimit / 1000).toFixed(0)}s，未中断）。任务句柄：job_id=${jobId}，thread_id=${thread.thread_id}，codex_session_id=${jobEntry.codex_session_id || '初始化中'}。请调用 collab_dispatch_status 查询进度、分段等待或取回完整回执。`,
          },
        ],
        structuredContent: {
          status: 'running',
          async_handoff: true,
          job_id: jobId,
          thread_id: thread.thread_id,
          codex_session_id: jobEntry.codex_session_id,
          snapshot,
        },
      };
    }

    return {
      content: [{ type: 'text', text: jobEntry.reply_text }],
      structuredContent: {
        status: jobEntry.status,
        job_id: jobId,
        thread_id: thread.thread_id,
        codex_session_id: jobEntry.codex_session_id,
        snapshot,
      },
    };
  },
);

// 5b. 异步派单状态查询、分段等待与完整回执取回（避免宿主 MCP 3 分钟硬超时断连）
server.registerTool(
  'collab_dispatch_status',
  {
    title: '查询或等待异步派单回执',
    description:
      '查询由 collab_dispatch_codex 转入后台执行的任务状态；支持通过 wait_ms 分段等待并在完成后取回完整回复，也可按 thread_id 读取已落盘的最近 Codex 回执。',
    inputSchema: {
      job_id: z.string().optional().describe('由 collab_dispatch_codex 返回的 job_id'),
      thread_id: z.string().optional().describe('关联任务链 ID（当 MCP 重启或未记录 job_id 时用于从本地存储读取已落盘回执）'),
      wait_ms: z.number().int().min(0).max(90000).optional().describe('可选分段等待毫秒数（默认 0 立即返回，上限 90000）'),
    },
  },
  async (args = {}) => {
    let job = args.job_id ? asyncJobs.get(args.job_id) : null;
    if (!job && args.thread_id) {
      for (const item of asyncJobs.values()) {
        if (item.thread_id === args.thread_id) job = item;
      }
    }
    const waitMs = Math.min(90000, Math.max(0, Number(args.wait_ms || 0)));
    if (job && job.status === 'running' && waitMs > 0 && job.done) {
      let timer;
      await Promise.race([
        job.done,
        new Promise((resolve) => {
          timer = setTimeout(resolve, waitMs);
          timer.unref?.();
        }),
      ]);
      clearTimeout(timer);
    }

    if (job) {
      const live = store.getThread(job.thread_id)?.live_run;
      if (job.status === 'running') {
        return {
          content: [
            {
              type: 'text',
              text: `任务仍在执行（job_id=${job.job_id}，thread_id=${job.thread_id}，阶段=${live?.phase || '运行中'}，细节=${live?.detail || ''}）。可稍后再次调用 collab_dispatch_status。`,
            },
          ],
          structuredContent: {
            status: 'running',
            job_id: job.job_id,
            thread_id: job.thread_id,
            codex_session_id: job.codex_session_id,
            phase: live?.phase || '运行中',
            detail: live?.detail || '',
          },
        };
      }
      return {
        content: [{ type: 'text', text: job.reply_text || `任务已结束（状态：${job.status}）。` }],
        structuredContent: {
          status: job.status,
          job_id: job.job_id,
          thread_id: job.thread_id,
          codex_session_id: job.codex_session_id,
          ended_at: job.ended_at,
        },
      };
    }

    if (args.thread_id) {
      const t = store.getThread(args.thread_id);
      if (!t) return { isError: true, content: [{ type: 'text', text: `未找到任务链 ${args.thread_id}` }] };
      const msgs = store.getMessages(args.thread_id, { limit: 20, includeMemo: false });
      const lastCodex = [...msgs].reverse().find((m) => m.sender === 'codex' && ['summary', 'blocked', 'review'].includes(m.kind));
      const text = t.live_run?.active
        ? `任务链 ${args.thread_id} 正在执行：${t.live_run.phase} · ${t.live_run.detail}`
        : lastCodex
          ? `已从本地持久化记录读取最新 Codex 回执（${lastCodex.title}）：\n\n${lastCodex.summary}`
          : `任务链 ${args.thread_id} 当前状态为 ${t.status}，尚无 Codex 交卷记录。`;
      return {
        content: [{ type: 'text', text }],
        structuredContent: {
          status: t.live_run?.active ? 'running' : t.status,
          thread_id: t.thread_id,
          codex_session_id: t.codex_session_id || '',
          last_reply: lastCodex ? { id: lastCodex.id, title: lastCodex.title, summary: lastCodex.summary, files: lastCodex.files } : null,
        },
      };
    }

    return { isError: true, content: [{ type: 'text', text: '请提供 job_id 或 thread_id。' }] };
  },
);

// 6. 调用 Codex 做独立只读 Code Review
registerAppTool(
  server,
  'collab_review_codex',
  {
    title: '派发 Codex 独立 Code Review',
    description: '调用本机 codex review 对当前工作区变更进行只读第二模型审查，结果自动记录到协作室聊天窗口。',
    inputSchema: {
      thread_id: z.string().optional().describe('关联的任务链 ID'),
      workspace: z.string().describe('项目工作目录绝对路径'),
      focus: z.string().optional().describe('重点审查关注点（例如边界条件、并发、安全漏洞）'),
      model: z.string().optional().describe('可选：指定 Codex 模型'),
      reasoning_effort: z.enum(['low', 'medium', 'high', 'xhigh']).optional(),
      dry_run: z.boolean().optional(),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
    },
  },
  async (args) => {
    const blocked = guardNoRecursion();
    if (blocked) return blocked;
    const thread = store.upsertThread({
      thread_id: args.thread_id,
      title: args.thread_id ? undefined : 'Codex 独立代码审查',
      workspace: args.workspace,
      status: 'waiting_review',
      codex_model: args.model || undefined,
      codex_reasoning: args.reasoning_effort || undefined,
    });

    store.appendMessage(thread.thread_id, {
      sender: 'antigravity',
      role: thread.lead === 'antigravity' ? 'lead' : 'worker',
      kind: 'dispatch',
      model: thread.antigravity_model,
      title: '请求独立 Code Review',
      summary: args.focus ? `重点关注：${args.focus}` : '请对当前工作区代码改动做独立只读 Code Review，直接给出高风险缺陷与修改建议（零废话）。',
      status: 'ok',
    });

    const res = await runCodexReview({
      cwd: args.workspace,
      prompt: args.focus || '',
      model: args.model || '',
      reasoningEffort: args.reasoning_effort || '',
      dryRun: Boolean(args.dry_run),
    });

    store.appendMessage(thread.thread_id, {
      sender: 'codex',
      role: 'reviewer',
      kind: 'review',
      model: args.model || thread.codex_model,
      reasoning_effort: args.reasoning_effort || thread.codex_reasoning,
      duration_ms: res.durationMs,
      title: res.ok ? 'Codex 审查结论' : 'Codex 审查受阻',
      summary: res.ok ? res.summary : res.error,
      status: res.ok ? 'ok' : 'error',
    });

    const snapshot = store.getModelSafeSnapshot(thread.thread_id);
    return {
      content: [
        {
          type: 'text',
          text: res.ok
            ? `Codex Review 完成（耗时 ${(res.durationMs / 1000).toFixed(1)}s）：\n${res.summary}`
            : `Codex Review 失败：${res.error}`,
        },
      ],
      structuredContent: snapshot,
    };
  },
);

// 7. 反向通道：Codex 指挥 Antigravity 干活
registerAppTool(
  server,
  'collab_dispatch_antigravity',
  {
    title: '派单给 Antigravity 执行',
    description:
      '供 Codex 主控或反向协同时向 Antigravity 派发任务（如浏览器可视化实测、UI 审查、外部插件工具联动、规划验收）。自动写入协作室并尝试唤醒运行中的 Antigravity。',
    inputSchema: {
      thread_id: z.string().optional().describe('协作任务链 ID'),
      title: z.string().describe('派单标题'),
      workspace: z.string().optional().describe('项目工作目录绝对路径'),
      objective: z.string().describe('明确任务目标与硬约束'),
      files: z.array(z.string()).optional().describe('相关文件路径'),
      acceptance: z.string().optional().describe('任务约束及验收依据'),
      antigravity_model: z.string().optional().describe('可选：建议 Antigravity 使用的模型档位（如 flash / pro）'),
      codex_model: z.string().optional().describe('可选：标注发起方 Codex 当前所用模型'),
      dry_run: z.boolean().optional(),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
    },
  },
  async (args) => {
    const blocked = guardNoRecursion();
    if (blocked) return blocked;
    const previous = args.thread_id ? store.getThread(args.thread_id) : null;
    const permission = previous?.permission_mode || previous?.team_config?.permission_mode || 'workspace-write';
    if(permission!=='workspace-write')return {isError:true,content:[{type:'text',text:'当前权限不允许通过旧桌面入口派发给 Antigravity。请使用支持此权限的成员。'}]};
    const thread = store.upsertThread({
      thread_id: args.thread_id,
      title: args.title,
      workspace: args.workspace || '',
      lead: 'codex',
      status: 'pending_antigravity',
      codex_model: args.codex_model || undefined,
      antigravity_model: args.antigravity_model || undefined,
    });

    const promptForAgy = [
      `【来自 Codex 的双向协作派单 | 任务链 ${thread.thread_id}】`,
      `任务：${args.title}`,
      args.workspace ? `工作目录：${args.workspace}` : '',
      `目标与约束：\n${args.objective}`,
      args.files?.length ? `关键文件：\n- ${args.files.join('\n- ')}` : '',
      args.acceptance ? `验收依据：\n${args.acceptance}` : '',
      `完成后请调用 collab_post_summary(thread_id="${thread.thread_id}", sender="antigravity", ...) 传回实际结果与任何未解决的问题。`,
    ]
      .filter(Boolean)
      .join('\n\n');

    store.upsertThread({
      thread_id: thread.thread_id,
      pending_for_antigravity: {
        title: args.title,
        prompt: promptForAgy,
        created_at: new Date().toISOString(),
      },
    });

    store.appendMessage(thread.thread_id, {
      sender: 'codex',
      role: 'lead',
      kind: 'dispatch',
      model: args.codex_model || thread.codex_model,
      title: `Codex → Antigravity：${args.title}`,
      summary: `${args.objective}${args.acceptance ? `\n验收要求：${args.acceptance}` : ''}`,
      files: args.files || [],
      status: 'pending',
    });

    const runtime = store.readAntigravityRuntime();
    const dispatchRes = await dispatchToAntigravity({
      runtime,
      title: `[Codex派单] ${args.title}`,
      prompt: promptForAgy,
      model: args.antigravity_model || '',
      dryRun: Boolean(args.dry_run),
    });

    if (dispatchRes.dispatched) {
      store.upsertThread({ thread_id: thread.thread_id, status: 'running' });
    }

    store.appendMessage(thread.thread_id, {
      sender: 'system',
      role: 'system',
      kind: 'note',
      title: dispatchRes.dispatched ? '已自动唤醒 Antigravity' : '已写入协作室待承接队列',
      summary: dispatchRes.note,
      status: dispatchRes.dispatched ? 'ok' : 'pending',
    });

    const snapshot = store.getDashboardSnapshot(thread.thread_id);
    return {
      content: [
        {
          type: 'text',
          text: `任务链 ${thread.thread_id} 派单结果：${dispatchRes.note}`,
        },
      ],
      structuredContent: snapshot,
    };
  },
);

// 8. 双向通用：记录精简工作摘要 / 规划 / 验收结果到聊天室（0 额外模型调用）
registerAppTool(
  server,
  'collab_post_summary',
  {
    title: '写入对话式工作摘要',
    description:
      '将 Antigravity 或 Codex 的规划结论、验收结果、执行回执或卡点以精简对话气泡写入协作室，同时更新任务状态与可选共享状态卡。',
    inputSchema: {
      thread_id: z.string().optional().describe('协作任务链 ID（省略则创建新任务链）'),
      thread_title: z.string().optional().describe('新建任务链时的名称'),
      workspace: z.string().optional(),
      sender: z.enum(['antigravity', 'codex', 'user', 'system']).describe('发言方'),
      role: z.enum(['lead', 'worker', 'reviewer', 'user', 'system']).optional(),
      kind: z.enum(['plan', 'negotiate', 'dispatch', 'summary', 'review', 'rework', 'accept', 'blocked', 'note']),
      model: z.string().optional().describe('本轮实际使用的模型名'),
      title: z.string().describe('气泡小标题（如“方案规划”“验收通过”“返工意见”）'),
      summary: z.string().describe('精简自然语言对话式工作摘要'),
      files: z.array(z.string()).optional().describe('相关/修改的文件路径'),
      verification: z.string().optional().describe('实测验证命令与结果'),
      next_step: z.string().optional().describe('下一步动作'),
      thread_status: z.enum(['active', 'negotiating', 'running', 'waiting_review', 'pending_antigravity', 'done', 'blocked']).optional(),
      clear_pending_antigravity: z.boolean().optional(),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
    },
  },
  async (args) => {
    const blocked = guardNoRecursion();
    if (blocked) return blocked;
    const thread = store.upsertThread({
      thread_id: args.thread_id,
      title: args.thread_title || (args.thread_id ? undefined : args.title),
      workspace: args.workspace,
      status: args.thread_status || (args.kind === 'accept' ? 'done' : undefined),
      ...(args.sender === 'antigravity' && args.model ? { antigravity_model: args.model } : {}),
      ...(args.sender === 'codex' && args.model ? { codex_model: args.model } : {}),
      ...(args.clear_pending_antigravity ? { pending_for_antigravity: null } : {}),
    });

    const msg = store.appendMessage(thread.thread_id, {
      sender: args.sender,
      role: args.role || (thread.lead === args.sender ? 'lead' : 'worker'),
      kind: args.kind,
      model: args.model || (args.sender === 'antigravity' ? thread.antigravity_model : args.sender === 'codex' ? thread.codex_model : ''),
      title: args.title,
      summary: args.summary,
      files: args.files || [],
      verification: args.verification || '',
      next_step: args.next_step || '',
      status: args.kind === 'blocked' ? 'warning' : 'ok',
    });

    if (args.files?.length) {
      store.updateContext(thread.thread_id, { modified_files: args.files });
    }

    const snapshot = store.getDashboardSnapshot(thread.thread_id);
    return {
      content: [{ type: 'text', text: `已记录到协作室（任务链 ${thread.thread_id}，消息 ${msg.id}）。` }],
      structuredContent: snapshot,
    };
  },
);

// 9. 列出本机现有的 Codex 桌面端 / CLI 任务（纯本地只读，0 额度消耗）
server.registerTool(
  'collab_list_codex_sessions',
  {
    title: '列出本机 Codex 现有任务',
    description:
      '只读读取本机 ~/.codex 会话记录，列出最近的 Codex 桌面端或 CLI 任务（ID、标题、项目目录、模型、当前状态），用于选择要跟踪的现有任务。不消耗任何额度。',
    inputSchema: {
      limit: z.number().int().min(1).max(50).optional().describe('返回最近条数，默认 15'),
      include_subagents: z.boolean().optional().describe('是否包含内部子 Agent 会话，默认 false'),
    },
  },
  async (args = {}) => {
    const sessions = listCodexSessions({
      limit: args.limit || 15,
      includeSubagents: Boolean(args.include_subagents),
      codexHome: cli.codexHome,
    });
    const lines = sessions.map(
      (s, i) =>
        `${i + 1}. [${s.id.slice(0, 8)}] ${s.title} | 状态:${s.rate_limited ? '等待额度刷新' : s.state} | 目录:${s.cwd || '无'} | 更新:${s.updated_at}`,
    );
    return {
      content: [
        {
          type: 'text',
          text: lines.length
            ? `本机最近的 Codex 现有任务（共 ${sessions.length} 条）：\n${lines.join('\n')}`
            : '未在本机 ~/.codex 中找到活跃的 Codex 会话记录。',
        },
      ],
      structuredContent: { sessions },
    };
  },
);

// 10. 跟踪现有 Codex 任务：零额度后台监听，正常完成后自动提取摘要并通知/唤醒 Antigravity 接棒
registerAppTool(
  server,
  'collab_watch_codex',
  {
    title: '跟踪 Codex 现有任务并自动交棒',
    description:
      '对本机已有的 Codex 桌面端或 CLI 任务建立零额度后台监听（支持按 ID 或标题关键词匹配）。遇到限额中断会继续等待 Codex Auto Resume 续跑，直到真正正常完成后自动提取最终摘要与改动文件并唤醒 Antigravity 执行后续工作。',
    inputSchema: {
      action: z.enum(['watch', 'list', 'cancel', 'check_now']).describe('watch 开始跟踪；list 查看跟踪列表；cancel 取消跟踪；check_now 立即检查一次'),
      codex_session: z.string().optional().describe('action=watch 时必填：Codex 会话 UUID（支持前缀）或标题/目录关键词'),
      followup_prompt: z.string().optional().describe('action=watch 时必填：Codex 完成后要交给 Antigravity 执行的具体工作'),
      thread_id: z.string().optional().describe('可选：绑定到已有的协作室任务链 ID'),
      antigravity_model: z.string().optional().describe('可选：唤醒 Antigravity 时建议使用的模型档位'),
      trigger_if_already_completed: z.boolean().optional().describe('默认 false：仅等待下一次新完成；若该任务已经完成并想立刻交棒则传 true'),
      watch_id: z.string().optional().describe('action=cancel 或 check_now 时指定跟踪 ID'),
      dry_run: z.boolean().optional().describe('仅用于无副作用测试检查，不实际调用 Antigravity 接口'),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
    },
  },
  async (args) => {
    if (args.action === 'list') {
      const watches = store.listWatches();
      const lines = watches.map(
        (w) =>
          `- [${w.watch_id}] ${w.codex_title} (Codex:${w.codex_session_id.slice(0, 8)}) | 跟踪状态:${w.status} | Codex状态:${w.last_codex_state} | 后续:${w.followup_prompt.slice(0, 60)}`,
      );
      return {
        content: [
          {
            type: 'text',
            text: lines.length ? `当前 Codex 任务跟踪列表：\n${lines.join('\n')}` : '当前没有任何 Codex 任务跟踪记录。',
          },
        ],
        structuredContent: store.getDashboardSnapshot(),
      };
    }

    if (args.action === 'cancel') {
      if(args.dry_run)return {content:[{type:'text',text:'仅预检，未取消跟踪。'}]};
      if (!args.watch_id) {
        return { content: [{ type: 'text', text: '取消跟踪需要提供 watch_id。' }] };
      }
      const w = store.upsertWatch({ watch_id: args.watch_id, status: 'cancelled' });
      return {
        content: [{ type: 'text', text: `已取消跟踪任务 ${w.watch_id}（${w.codex_title}）。` }],
        structuredContent: store.getDashboardSnapshot(w.thread_id),
      };
    }

    if (args.action === 'check_now') {
      const res = await watchManager.checkAll({
        watchId: args.watch_id || '',
        dryRun: Boolean(args.dry_run),
      });
      const msg = args.dry_run?'仅预检，发现 '+res.triggered.length+' 个新完成事件，未执行交棒。':res.triggered.length
        ? `已检查 ${res.checked} 条跟踪，其中 ${res.triggered.length} 条检测到 Codex 正常完成，结果请见活动。`
        : `已检查 ${res.checked} 条活跃跟踪，尚无新的正常完成事件（仍在零消耗等待）。`;
      return {
        content: [{ type: 'text', text: msg }],
        structuredContent: store.getDashboardSnapshot(),
      };
    }

    // action === 'watch'
    if (!args.codex_session || !args.followup_prompt) {
      return {
        content: [{ type: 'text', text: '创建跟踪需要同时提供 codex_session（会话 ID 或标题关键词）与 followup_prompt（完成后交给 Antigravity 的任务）。' }],
      };
    }

    const session = findCodexSessionByIdOrQuery(args.codex_session, { codexHome: cli.codexHome });
    if (!session || !session.rollout_path) {
      return {
        content: [
          {
            type: 'text',
            text: `未找到匹配的本机 Codex 会话「${args.codex_session}」。可先调用 collab_list_codex_sessions 查看可用会话。`,
          },
        ],
      };
    }

    if(args.dry_run)return {content:[{type:'text',text:'已找到目标会话，仅预检，未创建跟踪或派发任务。'}]};
    const thread=await trackingThread(args.thread_id,session,args.followup_prompt);
    const watch = store.upsertWatch({
      codex_session_id: session.id,
      codex_title: session.title,
      rollout_path: session.rollout_path,
      cwd: session.cwd,
      thread_id: thread.thread_id,
      baseline_turn_id: session.last_complete_turn_id || '',
      trigger_if_already_completed: Boolean(args.trigger_if_already_completed),
      followup_prompt: args.followup_prompt,
      antigravity_model: args.antigravity_model || '',
      status: 'watching',
      last_codex_state: session.rate_limited ? 'waiting_quota_reset' : session.state,
    });

    store.appendMessage(thread.thread_id, {
      sender: 'system',
      role: 'system',
      kind: 'note',
      session_id: session.id,
      title: '已开启零额度任务跟踪',
      summary: `已绑定跟踪 Codex 现有任务「${session.title}」（ID: ${session.id}，当前状态: ${session.rate_limited ? '等待额度刷新' : session.state}）。等待期间 0 额度消耗；一旦 Codex 正常完成，将自动提取摘要与改动文件并通知 Antigravity 执行：\n${args.followup_prompt}`,
      status: 'ok',
    });

    let immediateNote = '';
    if (args.trigger_if_already_completed) {
      const checkRes = await watchManager.checkAll({ watchId: watch.watch_id, dryRun: Boolean(args.dry_run) });
      if (checkRes.triggered.length) {
        immediateNote = `\n（检测到该任务已处于完成状态，已立即触发交棒：${checkRes.triggered[0].dispatch.note||'请查看活动'}）`;
      }
    }

    const snapshot = store.getDashboardSnapshot(thread.thread_id);
    return {
      content: [
        {
          type: 'text',
          text: `已开启跟踪（Watch ID: ${watch.watch_id}，协作任务链: ${thread.thread_id}）。目标 Codex 会话：${session.title} (${session.id})，当前状态：${session.rate_limited ? '等待额度刷新' : session.state}。等待期间 0 额度消耗。${immediateNote}`,
        },
      ],
      structuredContent: snapshot,
    };
  },
);

// 11. 一键唤起独立桌面应用「Agent 协作室」（Antigravity 与 Codex 两侧均可调用）
server.registerTool(
  'collab_open_studio',
  {
    title: '唤起独立榫合 | Tenmor 桌面窗口',
    description:
      '打开独立的「榫合 | Tenmor · Agent 协作室」三栏桌面窗口（左栏会话管理、中栏群聊与全能输入框、右栏任务状态与 Diff），支持从 Antigravity 与 Codex 两侧一键唤起或聚焦指定协作会话。不消耗大模型额度。',
    inputSchema: {
      thread_id: z.string().optional().describe('可选：直接定位到指定的协作会话 ID'),
      dry_run: z.boolean().optional().describe('仅校验端口与启动参数，不实际弹窗'),
    },
  },
  async (args = {}) => {
    const res = await invokeStudioLauncher({
      sessionId: args.thread_id || '',
      dataDir: cli.dataDir,
      dryRun: Boolean(args.dry_run),
    });
    return {
      content: [{ type: 'text', text: res.note || (res.ok ? '已唤起榫合 | Tenmor' : '唤起失败') }],
      structuredContent: res,
    };
  },
);


server.registerTool('collab_workspace',{
  title:'协作室工作台（仅界面）',
  description:'由侧栏读取共享后台的会话或执行用户操作。',
  inputSchema:{action:z.string(),payload:z.record(z.string(),z.unknown()).optional()},
  _meta:{ui:{visibility:['app']}},
},async({action,payload})=>{
  try {
    const result=await callService(cli.dataDir,action,payload||{},'plugin');
    return {content:[],structuredContent:Array.isArray(result)?{tenmorArray:true,items:result}:result};
  } catch(e) {return {content:[{type:'text',text:e.message}],isError:true};}
});
server.registerTool('collab_members',{
  title:'查看会话成员',
  description:'返回本次会话的成员 ID、称呼、主 Agent 和模型。称呼只供辨认。',
  inputSchema:{thread_id:z.string()},
},async({thread_id})=>{
  const data=await callService(cli.dataDir,'members',{id:thread_id},'mcp');
  return {content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data};
});
server.registerTool('collab_dispatch_member',{
  title:'按会话成员派单',
  description:'仅应用户明确要求向指定本地成员派单。不能发送给 API，不能替用户授权。执行中的协作请在活动详情补充要求。',
  inputSchema:{thread_id:z.string(),member_id:z.string(),task:z.string().min(1),dry_run:z.boolean().optional()},
},async({thread_id,member_id,task,dry_run})=>{
  const blocked = guardNoRecursion();
  if (blocked) return blocked;
  const current=await callService(cli.dataDir,'members',{id:thread_id},'mcp');
  if(!current.participants.some(p=>p.id===member_id&&p.local))return {isError:true,content:[{type:'text',text:'请指定当前会话的本地 Agent。'}]};
  const data=dry_run?{status:'dry_run'}:await callService(cli.dataDir,'dispatch',{id:thread_id,target:member_id,text:task,recursion_depth:recursionDepth()},'mcp');
  return {content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data};
});
server.registerTool('collab_activity',{
  title:'查看任务状态',
  description:'查看会话最近五轮的公开活动概要。',
  inputSchema:{thread_id:z.string()},
},async({thread_id})=>{
  const runs=await callService(cli.dataDir,'status',{id:thread_id},'mcp');
  return {content:[{type:'text',text:JSON.stringify(runs)}],structuredContent:{runs}};
});

async function main() {
  if (store.listWatches({onlyActive:true}).length) connect(cli.dataDir).catch(()=>{});
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[agent-collab] MCP Server 启动失败:', err);
  process.exit(1);
});
