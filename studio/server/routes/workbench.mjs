// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { check } from '../../../shared/io.mjs';
import { getWorkspaceDiffAsync } from '../workspace-index.mjs';
import { formatReviewBatchPrompt } from '../review.mjs';
import { classifyFile } from '../artifacts.mjs';
import { parseDocxPreview, parseXlsxPreview } from '../office-preview.mjs';
import { attachedFile, projectFile, openProject, previewReference } from '../desktop.mjs';
import { sameWorkspacePath } from '../conversations.mjs';

/**
 * 产物托管、多模态预览、文件打开器、Diff、审阅批注与 Worktree 隔离路由。
 * @param {any} deps
 * @returns {Record<string, (ctx: any) => any>}
 */
export function workbenchRoutes(deps) {
  const { events, scheduler: s, materials, reviews, worktrees, artifacts, media, localTools } = deps;

  return {
    reference({ b, projectDirs, attachmentDirs }) {
      return previewReference(projectDirs(), b.ref, {
        allowExternal: b.allow_external === true,
        extraAllowedDirs: attachmentDirs(),
        full: b.full === true,
        media,
        localTools,
      });
    },
    async diff({ b, thread, project }) {
      let targetDir = project(b.root);
      let wtId = '';
      if (b.worktree_id && worktrees) {
        const wt = check(worktrees.get(b.worktree_id), '工作树不存在', 404);
        check(wt.threadId === thread().thread_id, '无权查看其他会话的工作树', 403);
        targetDir = wt.worktreePath;
        wtId = wt.id;
      }
      const res = await getWorkspaceDiffAsync(targetDir, b.relative, { full: b.full === true, unassigned: !wtId && !!thread().unassigned });
      return { ...res, worktree_id: wtId, root: targetDir };
    },
    'worktree.list'({ thread }) {
      return worktrees ? Promise.all(worktrees.list(thread().thread_id).map((/** @type {any} */ w) => worktrees.inspect(w.id))) : [];
    },
    'worktree.patch'({ b, thread }) {
      check(worktrees, '工作树服务未启用', 500);
      const wt = check(worktrees.get(b.worktree_id), '工作树不存在', 404);
      check(wt.threadId === thread().thread_id, '工作树不属于此会话', 403);
      return worktrees.exportPatch(wt.id);
    },
    'worktree.preview'({ b, thread }) {
      check(worktrees, '工作树服务未启用', 500);
      const wt = check(worktrees.get(b.worktree_id), '工作树不存在', 404);
      check(wt.threadId === thread().thread_id, '工作树不属于此会话', 403);
      return worktrees.previewApply(wt.id);
    },
    async 'worktree.apply'({ id, b, thread }) {
      check(worktrees, '工作树服务未启用', 500);
      const wt = check(worktrees.get(b.worktree_id), '工作树不存在', 404);
      check(wt.threadId === thread().thread_id, '工作树不属于此会话', 403);
      check(!s.busy(id), '会话正在执行，暂不能合并工作树', 409);
      check(thread().permission_mode !== 'read-only', '只读模式禁止合并工作树', 403);
      s.acquireWorkspace({ ...thread(), permission_mode: 'workspace-write' });
      try { return await worktrees.applyToMain(wt.id, b.revision); }
      finally { s.resourceLocks.release(id); }
    },
    'worktree.remove'({ b, thread }) {
      check(worktrees, '工作树服务未启用', 500);
      const wt = check(worktrees.get(b.worktree_id), '工作树不存在', 404);
      check(wt.threadId === thread().thread_id, '工作树不属于此会话', 403);
      return worktrees.remove(wt.id, { force: b.force === true });
    },
    'review.list'({ thread }) {
      return reviews ? reviews.list(thread().thread_id) : [];
    },
    'review.add'({ id, b, thread, project }) {
      check(reviews, '审阅服务未启用', 500);
      if (b.worktree_id) check(worktrees?.get(b.worktree_id)?.threadId === id, '所选工作树不属于当前会话', 403);
      const root = (b.worktree_id || !b.root || sameWorkspacePath(project(), b.root)) ? '' : project(b.root);
      if (b.artifact_id || b.version_id) {
        const art = check(artifacts?.get(id, b.artifact_id), '批注产物不存在', 404);
        check(!b.worktree_id && art.relative === b.file && sameWorkspacePath(art.root, root || project()), '批注与产物路径不匹配', 409);
        check(!b.version_id || art.versions.some((/** @type {any} */ v) => v.version_id === b.version_id), '批注版本不存在', 409);
      }
      const item = reviews.add(thread().thread_id, { ...b, root });
      events.publish('review', id, { annotations: reviews.list(id) });
      return item;
    },
    'review.update'({ id, b, thread }) {
      check(reviews, '审阅服务未启用', 500);
      const item = reviews.update(thread().thread_id, b.annotation_id, b);
      events.publish('review', id, { annotations: reviews.list(id) });
      return item;
    },
    'review.remove'({ id, b, thread }) {
      check(reviews, '审阅服务未启用', 500);
      const res = reviews.remove(thread().thread_id, b.annotation_id);
      events.publish('review', id, { annotations: reviews.list(id) });
      return res;
    },
    async 'review.send'({ b, thread, project }) {
      check(reviews, '审阅服务未启用', 500);
      const tid = thread().thread_id;
      const all = reviews.list(tid);
      const ids = Array.isArray(b.annotation_ids) && b.annotation_ids.length ? new Set(b.annotation_ids) : null;
      const wt = b.worktree_id ? worktrees?.get(b.worktree_id) : null;
      if (b.worktree_id) check(wt?.threadId === tid, '所选工作树不属于当前会话', 403);
      const root = (wt || !b.root || sameWorkspacePath(project(), b.root)) ? '' : project(b.root);
      const picked = all.filter((/** @type {any} */ a) =>
        a.status === 'open' && (!ids || ids.has(a.id)) && (a.worktree_id || '') === (b.worktree_id || '') && (a.root || '') === root,
      );
      if (ids) check(picked.length === ids.size, '批注来源或状态已变化，请刷新后确认', 409);
      check(picked.length, '请先添加至少一条待处理的审阅批注');
      const diffMeta = await getWorkspaceDiffAsync(wt?.worktreePath || root || project(), '', { unassigned: !wt && !!thread().unassigned });
      check(!s.busy(tid), '请等待当前任务完成后再派回批注', 409);
      const current = reviews.list(tid);
      check(picked.every((/** @type {any} */ a) => current.some((/** @type {any} */ c) => c.id === a.id && c.status === 'open' && a.updated_at === c.updated_at)), '批注已更新，请重新核对', 409);
      const artMap = artifacts ? new Map(artifacts.list(tid).map((/** @type {any} */ a) => [a.id, a.current_version_id])) : null;
      const prompt = formatReviewBatchPrompt(picked, { extraNote: b.note || '', currentHead: diffMeta.head || '', artifactVersions: artMap });
      const targetId = b.target || '';
      const targetMember = targetId ? thread().participants.find((/** @type {any} */ p) => p.id === targetId) : null;
      if (targetId) check(targetMember, '所选成员已离开，请重新选择返工成员', 409);
      const ack = await s.send(tid, {
        text: prompt,
        target: targetId,
        task_id: b.task_id || '',
        sync: b.sync === true,
        ignore_mention: true,
        origin: targetMember?.kind === 'api' ? 'confirm' : 'review',
      });
      check(ack.status !== 'failed', ack.error || '投递失败，批注仍待发送', 409);
      reviews.markSent(tid, picked.map((/** @type {any} */ a) => a.id), { runId: ack.run_id || '', targetMemberId: targetId || thread().lead_id });
      events.publish('review', tid, { annotations: reviews.list(tid) });
      return { ...ack, sent_count: picked.length };
    },
    attach({ b, thread, project }) {
      return materials.put(thread().thread_id, b.relative ? attachedFile(project(), b.relative) : b.material);
    },
    preview({ b, thread }) {
      return materials.get(thread().thread_id, b.attachment);
    },
    'file.open'({ b, client, project, attachmentDirs }) {
      if (localTools && !b.reveal && typeof b.relative === 'string') {
        if (!b.allow_external && !path.isAbsolute(b.relative)) {
          const abs = projectFile(project(b.root), b.relative);
          return localTools.openWithLocalApp(abs, { appId: b.app_id || '', reveal: false });
        }
        if (b.allow_external && path.isAbsolute(b.relative)) {
          check(client === 'desktop', '请在独立桌面应用中打开项目外本机文件', 403);
          const candidate = path.resolve(b.relative);
          check(fs.statSync(candidate, { throwIfNoEntry: false })?.isFile(), '目标文件不存在', 404);
          const real = fs.realpathSync.native(candidate);
          check(!/\.(?:exe|com|msi|lnk|url|scr|hta|reg|pif|cpl|dll|sys|bat|cmd|zip|asar)$/i.test(real) && !real.split(path.sep).includes('.git'), '此类文件不可直接外部打开', 403);
          return localTools.openWithLocalApp(real, { appId: b.app_id || '', reveal: false });
        }
      }
      return openProject(project(b.root), b.relative, b.reveal === true, { allowExternal: b.allow_external === true, extraAllowedDirs: attachmentDirs() });
    },
    'tools.list'() {
      return localTools ? localTools.getConfig() : { apps: [], rules: [] };
    },
    'tools.save'({ b, client }) {
      check(client === 'desktop', '请在独立桌面应用中更改本地工具配置', 403);
      check(localTools, '本地工具服务未启用', 500);
      const cfg = localTools.saveConfig(b);
      events.publish('tools', '', { localTools: cfg });
      return cfg;
    },
    async 'tools.open'({ b, thread, project }) {
      check(localTools, '本地工具服务未启用', 500);
      const baseRoot = project(b.root);
      const rel = String(b.relative || '').replace(/\\/g, '/');
      const abs = projectFile(baseRoot, rel);
      const res = await localTools.openWithLocalApp(abs, { appId: b.app_id || '', reveal: b.reveal === true });
      if (artifacts) {
        try {
          artifacts.registerFile(thread().thread_id, baseRoot, rel, { source: 'workspace' });
          events.publish('artifacts', thread().thread_id, { artifacts: artifacts.list(thread().thread_id) });
        } catch {}
      }
      return res;
    },
    'artifacts.list'({ thread, projectDirs }) {
      check(artifacts, '产物服务未启用', 500);
      const tid = thread().thread_id;
      const ref = artifacts.refreshExternalChanges(tid);
      if (ref.changed.length) {
        events.publish('artifacts', tid, { artifacts: ref.items, changed: ref.changed.map((/** @type {any} */ a) => a.id) });
      }
      return artifacts.scanWorkspace(tid, projectDirs());
    },
    'artifacts.register'({ b, thread, project }) {
      check(artifacts, '产物服务未启用', 500);
      const tid = thread().thread_id;
      const baseRoot = project(b.root);
      const res = check(artifacts.registerFile(tid, baseRoot, b.relative, { source: 'user', note: b.note || '', forceSnapshot: b.snapshot === true }), '无法登记该文件，请确认文件位于当前项目中');
      events.publish('artifacts', tid, { artifacts: artifacts.list(tid) });
      return res;
    },
    'artifacts.refresh'({ thread }) {
      check(artifacts, '产物服务未启用', 500);
      const tid = thread().thread_id;
      const ref = artifacts.refreshExternalChanges(tid);
      if (ref.changed.length) {
        events.publish('artifacts', tid, { artifacts: ref.items, changed: ref.changed.map((/** @type {any} */ a) => a.id) });
      }
      return ref;
    },
    'artifacts.restore'({ b, thread, project }) {
      check(artifacts, '产物服务未启用', 500);
      const tid = thread().thread_id;
      const art = check(artifacts.get(tid, b.artifact_id), '产物不存在', 404);
      project(art.root);
      check(thread().permission_mode === 'workspace-write', '当前权限不允许覆盖项目原件', 403);
      check(!s.busy(tid), '项目正在写入，请稍后恢复', 409);
      s.acquireWorkspace(thread());
      let res;
      try { res = artifacts.restoreVersion(tid, b.artifact_id, b.version_id); }
      finally { s.resourceLocks.release(tid); }
      events.publish('artifacts', tid, { artifacts: artifacts.list(tid) });
      return res;
    },
    'artifacts.preview'({ id, b, thread, project }) {
      const baseRoot = project(b.root);
      const rel = String(b.relative || '').replace(/\\/g, '/');
      const abs = projectFile(baseRoot, rel);
      const stat = fs.statSync(abs);
      const { kind, mime } = classifyFile(abs);
      const opener = localTools ? localTools.resolveOpenerForFile(abs) : null;
      const openers = localTools
        ? (localTools.getConfig().apps || []).filter((/** @type {any} */ a) => a.id === 'system' || a.detected).map((/** @type {any} */ a) => ({ id: a.id, name: a.name, category: a.category }))
        : [];
      const openerMeta = {
        opener: opener?.app?.name || '系统默认关联程序',
        openerId: opener?.app?.id || 'system',
        ruleId: opener?.ruleId || '',
        openers,
      };
      let registered = null;
      if (artifacts) {
        const r = artifacts.registerFile(thread().thread_id, baseRoot, rel, { source: 'workspace' });
        registered = r?.artifact || null;
        if (r?.changed) events.publish('artifacts', id, { artifacts: artifacts.list(id) });
      }
      if (['image', 'audio', 'video', 'pdf'].includes(kind) && media) {
        const grant = media.issueGrant(abs);
        return {
          mode: 'media', kind, mime, name: path.basename(abs), relative: rel, root: baseRoot, bytes: stat.size,
          mediaUrl: grant.url, expiresInSec: grant.expiresInSec, ...openerMeta, artifact: registered,
        };
      }
      if (/\.docx$/i.test(abs)) {
        const docx = parseDocxPreview(abs);
        if (docx) {
          return {
            mode: 'office', officeKind: 'docx', kind, mime, name: path.basename(abs), relative: rel, root: baseRoot, bytes: stat.size,
            docx, ...openerMeta, artifact: registered,
          };
        }
      }
      if (/\.xlsx$/i.test(abs)) {
        const xlsx = parseXlsxPreview(abs);
        if (xlsx) {
          return {
            mode: 'office', officeKind: 'xlsx', kind, mime, name: path.basename(abs), relative: rel, root: baseRoot, bytes: stat.size,
            xlsx, ...openerMeta, artifact: registered,
          };
        }
      }
      if (['code', 'markdown'].includes(kind) || /\.(csv|tsv)$/i.test(abs) || (kind === 'document' && /\.(?:txt|rtf|md|tex)$/i.test(abs))) {
        const maxBytes = b.full === true ? 600000 : 180000;
        const truncated = stat.size > maxBytes;
        const fd = fs.openSync(abs, 'r');
        let text = '';
        try {
          const buf = Buffer.alloc(Math.min(stat.size, maxBytes));
          const n = fs.readSync(fd, buf, 0, buf.length, 0);
          text = buf.subarray(0, n).toString('utf8');
        } finally { fs.closeSync(fd); }
        return {
          mode: 'text', kind, mime, name: path.basename(abs), relative: rel, root: baseRoot, bytes: stat.size,
          text, truncated, ...openerMeta, artifact: registered,
        };
      }
      return {
        mode: 'external', kind, mime, name: path.basename(abs), relative: rel, root: baseRoot, bytes: stat.size,
        note: '此格式无法直接内嵌解析，点击右上角即可使用本机专业软件打开编辑，保存后点刷新自动同步新版本。',
        ...openerMeta, artifact: registered,
      };
    },
    'manifest.get'({ thread }) {
      return artifacts ? artifacts.getManifest(thread().thread_id) : { items: [], note: '' };
    },
    'manifest.save'({ b, thread }) {
      check(artifacts, '产物服务未启用', 500);
      const tid = thread().thread_id;
      const m = artifacts.saveManifest(tid, { items: b.items, note: b.note });
      events.publish('manifest', tid, { manifest: m });
      return m;
    },
    'manifest.send'({ b, thread, project }) {
      check(artifacts, '产物服务未启用', 500);
      const tid = thread().thread_id;
      for (const item of artifacts.getManifest(tid).items) project(item.root);
      const prompt = artifacts.formatManifestPrompt(tid, { extraNote: b.note || '' });
      const targetId = b.target || '';
      const targetMember = targetId ? thread().participants.find((/** @type {any} */ p) => p.id === targetId) : null;
      if (targetId) check(targetMember, '所选成员已离开，请重新选择', 409);
      return s.send(tid, { text: prompt, target: targetId, ignore_mention: true, origin: 'confirm' });
    },
  };
}
