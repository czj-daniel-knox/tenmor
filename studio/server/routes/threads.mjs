// @ts-check
import path from 'node:path';
import { check, validId, read, write } from '../../../shared/io.mjs';
import { listKnownWorkspaces, listWorkspaceFilesAsync, listLocalSkills, detectProjectRules } from '../workspace-index.mjs';
import { APP_VERSION } from '../../../shared/version.mjs';
import { pickFolder, pickFiles } from '../desktop.mjs';

/**
 * 会话、消息、全文搜索、草稿、上下文、工作区与项目管理路由。
 * @param {any} deps
 * @returns {Record<string, (ctx: any) => any>}
 */
export function threadRoutes(deps) {
  const { store, events, registry, scheduler: s, materials, localTools, usageLedger, playbooks, helpers } = deps;
  const { showConnections, showThread, broadcast, watches, room, getCachedUsage } = helpers;

  return {
    bootstrap({ id, client }) {
      store.migrate(registry.list());
      const threads = store.listThreads({ includeArchived: true }).map(showThread);
      const cfg = store.getStudioConfig();
      const preferred = threads.find((/** @type {any} */ item) => item.thread_id === (id || cfg.last_thread) && !item.archived);
      const selected = preferred || threads.find((/** @type {any} */ v) => !v.archived);
      const cachedUsage = getCachedUsage();
      return {
        cursor: events.cursor,
        threads,
        room: selected ? room(selected.thread_id) : null,
        connections: showConnections(registry, client),
        config: cfg,
        workspaces: listKnownWorkspaces(store),
        projects: store.listProjects(),
        watches: watches(),
        usage: cachedUsage?.items || [],
        usageDetail: cachedUsage || null,
        ledger: usageLedger ? usageLedger.summarize('week') : null,
        localTools: localTools ? localTools.getConfig() : null,
        playbooks: playbooks ? playbooks.list() : [],
        pending: s.pendingAttention(),
        version: APP_VERSION,
      };
    },
    poll({ b }) {
      return events.since(b.after);
    },
    room({ id }) {
      return room(id);
    },
    bookmark({ id, b, thread }) {
      const mid = validId(b.message);
      check(store.getMessages(thread().thread_id, { limit: 10000 }).some((/** @type {any} */ m) => m.id === mid), '未找到该条消息');
      return broadcast(id, store.change(id, (/** @type {any} */ t) => {
        const selected = new Set(t.bookmarks || []);
        if (b.value === true) selected.add(mid);
        else selected.delete(mid);
        t.bookmarks = [...selected];
      }, false));
    },
    'draft.get'({ thread }) {
      const dest = path.join(store.dataDir, 'drafts', thread().thread_id + '.json');
      if (!store.getStudioConfig().save_drafts) return {};
      return read(dest, {});
    },
    'draft.save'({ id, b, thread }) {
      const dest = path.join(store.dataDir, 'drafts', thread().thread_id + '.json');
      if (!store.getStudioConfig().save_drafts) return {};
      if (b.clearIf) {
        const draft = read(dest, {});
        const match = b.clearIf;
        if (
          draft.text?.trim() !== match.text ||
          !!draft.memo !== !!match.memo ||
          JSON.stringify((draft.files || []).map((/** @type {any} */ f) => f.id)) !== JSON.stringify(match.attachments)
        ) return {};
      }
      const text = String(b.text || '').slice(0, 100000);
      const files = materials.selected(id, b.attachments || []).map((/** @type {any} */ { id: fid, name, kind, bytes, hash }) => ({ id: fid, name, kind, bytes, hash }));
      return write(dest, { text, memo: !!b.memo, files });
    },
    messages({ b, thread }) {
      return store.getMessages(thread().thread_id, { limit: Math.min(Math.max(Number(b.limit) || 600, 100), 10000) });
    },
    'search.messages'({ b }) {
      return {
        query: String(b.query || '').trim(),
        results: store.searchMessages(b.query, { limit: Number(b.limit) || 30, includeArchived: b.include_archived === true }),
      };
    },
    create({ b }) {
      const next = store.createConversation({
        title: b.title,
        workspace: b.workspace,
        workspaces: b.workspaces,
        project_id: b.project_id,
        project_name: b.project_name,
        project_files: b.project_files,
        unassigned: b.unassigned,
      }, registry.list());
      store.updateStudioConfig({ last_thread: next.thread_id });
      return broadcast(next.thread_id, next);
    },
    fork({ b, thread }) {
      const srcId = thread().thread_id;
      const forked = store.forkConversation(srcId, {
        message_id: b.message_id || '',
        exclude_message: b.exclude_message === true,
        title: b.title || '',
      }, registry.list());
      const extraAtts = Array.isArray(b.extra_attachments) ? b.extra_attachments.filter(Boolean) : [];
      const cloneIds = [...new Set([...forked.attachmentIds, ...extraAtts])];
      if (cloneIds.length) materials.cloneFor(srcId, forked.thread.thread_id, cloneIds);
      store.updateStudioConfig({ last_thread: forked.thread.thread_id });
      return broadcast(forked.thread.thread_id, forked.thread);
    },
    patch({ id, b, thread }) {
      check(!b.archived || !s.busy(id), '请先停止本次协作再归档');
      if (b.workspace !== undefined || b.unassigned !== undefined || b.workspaces !== undefined || b.project_id !== undefined) {
        check(!s.busy(id), '协作执行中无法切换项目归属');
      }
      if (b.permission_mode !== undefined || b.approval_policy !== undefined) s.clearSessionApprovals(id);
      const hasHistory = store.getMessages(thread().thread_id, { limit: 1 }).length > 0 || s.runs(thread().thread_id).length > 0;
      return broadcast(id, store.patch(thread().thread_id, b, { hasHistory }));
    },
    'message.edit'({ id, b, thread }) {
      const updated = store.updateMemoMessage(thread().thread_id, b.message_id, b.text);
      events.publish('external', id, { edited: updated.id });
      return updated;
    },
    context({ id, b, thread }) {
      const context = store.updateContext(thread().thread_id, b.fields, { replace: true, expected: b.expected });
      events.publish('context', id, { context });
      return context;
    },
    files({ b, project }) {
      return listWorkspaceFilesAsync(project(b.root), b.query);
    },
    skills() {
      return listLocalSkills();
    },
    rules({ b, thread, project }) {
      return detectProjectRules(project(b.root), { unassigned: !!thread().unassigned });
    },
    workspaces() {
      return listKnownWorkspaces(store);
    },
    projects() {
      return store.listProjects();
    },
    'project.save'({ b }) {
      const item = store.saveProject({ id: b.project_id || b.id || '', name: b.name || '', folders: b.folders || [], files: b.files || [] });
      events.publish('projects', '', { projects: store.listProjects() });
      return item;
    },
    'project.remove'({ b }) {
      const res = store.removeProject(b.project_id || b.id);
      events.publish('projects', '', { projects: res.projects });
      return res;
    },
    pick({ b }) {
      return pickFolder({ multi: b.multi === true, title: b.title || '' });
    },
    'pick.files'({ b }) {
      return pickFiles({ multi: b.multi !== false, title: b.title || '' });
    },
  };
}
