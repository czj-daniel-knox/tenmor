// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { check, validId } from '../../shared/io.mjs';
import { directory, sameWorkspacePath } from './conversations.mjs';
import { threadRoutes } from './routes/threads.mjs';
import { collabRoutes } from './routes/collab.mjs';
import { workbenchRoutes } from './routes/workbench.mjs';
import { systemRoutes } from './routes/system.mjs';

const pluginOps = new Set((
  'bootstrap room draft.save draft.get messages search.messages poll usage usage.ledger watch.list watch.add watch.cancel watch.check watch.send codex.open codex.sessions ' +
  'create fork patch bookmark reference member members send stop recall message.edit edit resend retry answer detail context preview attach files skills workspaces projects project.save project.remove pick pick.files diff file.open desktop ' +
  'review.list review.add review.update review.remove review.send pending.list handoff.prepare rules worktree.list worktree.patch worktree.preview worktree.apply worktree.remove ' +
  'artifacts.list artifacts.register artifacts.refresh artifacts.restore artifacts.preview manifest.get manifest.save manifest.send run.signoff ' +
  'tools.list tools.open playbooks.list playbooks.save playbooks.remove playbooks.restore playbooks.render ' +
  'side.list side.ask side.clear'
).split(' '));
const restricted = new Set(['members', 'dispatch', 'status', 'watch.checkReport', 'mcp.claim', 'mcp.release']);

/**
 * @param {any} reg
 * @param {string} client
 */
function showConnections(reg, client) {
  return reg.list().map((/** @type {any} */ c) => {
    if (client === 'plugin') {
      delete c.args;
      delete c.executable;
      delete c.env;
    }
    return c;
  });
}

/** @param {any} thread */
function showThread(thread) {
  if (!thread) return null;
  const {
    thread_id, title, workspace, workspaces, project_id, project_name, project_files, forked_from,
    unassigned = false, participants, lead_id, pending_lead_id, pinned, archived, status, strategy,
    permission_mode, approval_policy = 'ask', created_at, updated_at, live_run, codex_session_id, bookmarks = [],
  } = thread;
  return {
    thread_id, title, workspace,
    ...(Array.isArray(workspaces) && workspaces.length ? { workspaces } : {}),
    ...(project_id ? { project_id } : {}),
    ...(project_name ? { project_name } : {}),
    ...(Array.isArray(project_files) && project_files.length ? { project_files } : {}),
    ...(forked_from ? { forked_from } : {}),
    unassigned: !!unassigned, participants, lead_id, pending_lead_id, pinned, archived, status, strategy,
    permission_mode, approval_policy, created_at, updated_at, live_run, codex_session_id, bookmarks,
  };
}

/** @param {any} deps */
export function operations(deps) {
  const { store, events, scheduler: s, reviews, worktrees, artifacts } = deps;
  /** @type {any} */
  let cachedUsage = null;
  /**
   * @param {string} id
   * @param {any} thread
   */
  const broadcast = (id, thread) => {
    events.publish('thread', id, { thread: showThread(thread) });
    return showThread(thread);
  };
  const watches = () => store.listWatches().map((/** @type {any} */ { rollout_path, ...w }) => w);
  /** @param {string} id */
  function room(id) {
    const thread = showThread(store.getThread(id));
    check(thread, '找不到会话', 404);
    return {
      thread,
      messages: store.getMessages(id, { limit: 300 }),
      context: store.getContext(id),
      runs: s.runs(id),
      followups: s.followups(id),
      annotations: reviews ? reviews.list(id) : [],
      worktrees: worktrees ? worktrees.list(id) : [],
      artifacts: artifacts ? artifacts.list(id) : [],
      manifest: artifacts ? artifacts.getManifest(id) : { items: [], note: '' },
      busy: s.busy(id),
    };
  }

  const helpers = {
    showConnections,
    showThread,
    broadcast,
    watches,
    room,
    getCachedUsage: () => cachedUsage,
    setCachedUsage: (/** @type {any} */ next) => { cachedUsage = next; },
  };
  const fullDeps = { ...deps, helpers };
  /** @type {Record<string, (ctx: any) => any>} */
  const routes = {
    ...threadRoutes(fullDeps),
    ...collabRoutes(fullDeps),
    ...workbenchRoutes(fullDeps),
    ...systemRoutes(fullDeps),
  };

  /**
   * @param {string} action
   * @param {Record<string, any>} [b]
   * @param {string} [client]
   */
  return async function invoke(action, b = {}, client = 'desktop') {
    if (client === 'plugin') check(pluginOps.has(action), '请在独立应用中执行此操作', 403);
    if (client === 'mcp') check(restricted.has(action), '此操作仅提供给用户界面', 403);
    const handler = Object.hasOwn(routes, action) ? routes[action] : null;
    if (!handler) throw Object.assign(new Error('操作不可用'), { status: 404 });

    const id = b.id && !action.startsWith('playbooks.') ? validId(b.id) : '';
    const t = id ? store.getThread(id) : null;
    const thread = () => check(t, '请先选择会话', 404);
    const projectDirs = () => {
      const cur = thread();
      const raw = Array.isArray(cur.workspaces) && cur.workspaces.length ? cur.workspaces : [cur.workspace || store.getStudioConfig().default_workspace];
      return raw.filter(Boolean).map((/** @type {string} */ d) => directory(d));
    };
    const attachmentDirs = () => {
      const cur = thread();
      const dirs = (cur.participants || []).map((/** @type {any} */ p) => path.join(store.dataDir, 'sessions', p.id, 'attachments'));
      return dirs.filter((/** @type {string} */ d) => fs.existsSync(d));
    };
    /** @param {string} [overrideRoot] */
    const project = (overrideRoot = '') => {
      const dirs = projectDirs();
      if (overrideRoot && typeof overrideRoot === 'string' && overrideRoot.trim()) {
        const hit = dirs.find((/** @type {string} */ d) => sameWorkspacePath(d, overrideRoot));
        check(hit, '所选目录不属于当前项目', 403);
        return hit;
      }
      return dirs[0];
    };
    return handler({ action, id, b, client, t, thread, projectDirs, attachmentDirs, project });
  };
}
