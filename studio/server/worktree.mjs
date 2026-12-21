import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { uid, now, check, validId, read, write, locked } from '../../shared/io.mjs';
import { runGitAsync, parsePorcelainV2Z } from './workspace-index.mjs';

// 统一 Git Worktree 隔离层：由 Tenmor 调度层统一创建、绑定成员会话、安全校验与 Patch 回写

const norm = (p) => path.resolve(String(p || '')).replace(/[\\/]+$/, '').toLowerCase();

// Only operations on the same binding or destination need to wait for each other.
const pending = new Map();
async function serial(key, fn) {
  const previous = pending.get(key);
  const next = (previous || Promise.resolve()).catch(() => {}).then(fn);
  pending.set(key, next);
  try { return await next; }
  finally { if (pending.get(key) === next) pending.delete(key); }
}

const patchArgs = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--binary', '--full-index'];
const revisionOf = patch => createHash('sha256').update(patch).digest('hex');

export class WorktreeManager {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.root = path.join(dataDir, 'worktrees');
    this.file = path.join(dataDir, 'worktrees.json');
  }

  _readAll() {
    return read(this.file, []);
  }

  // Re-read under the shared store lock after Git returns. No await inside locked().
  _save(id, changes, create = false) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    return locked(this.file, () => {
      const all = this._readAll();
      let row = all.find(w => w.id === id);
      if (create && !row) all.push(row = { id });
      check(row && row.state !== 'removed', '工作树已移除，请刷新列表', 409);
      Object.assign(row, changes, { updatedAt: now() });
      write(this.file, all);
      return row;
    });
  }

  list(threadId = '') {
    const all = this._readAll();
    return threadId ? all.filter((w) => w.threadId === threadId && w.state !== 'removed') : all.filter((w) => w.state !== 'removed');
  }

  get(id) {
    return this._readAll().find((w) => w.id === id && w.state !== 'removed') || null;
  }

  /**
   * 为指定项目 + 会话 + 成员准备或复用独立 Git Worktree（供 Codex App Server / ACP / Pi 统一使用）。
   */
  async ensure({ threadId, memberId, projectRoot, sessionId = '' }) {
    validId(threadId);
    validId(memberId);
    const absProject = path.resolve(projectRoot);
    const top = await runGitAsync(absProject, ['rev-parse', '--show-toplevel']);
    check(top.status === 0 && top.stdout.trim(), '当前项目不是 Git 仓库，无法创建独立工作树');
    const repoRoot = path.resolve(top.stdout.trim());

    const key = JSON.stringify([norm(this.file), norm(repoRoot), threadId, memberId]);
    return serial(key, () => this._ensure({ threadId, memberId, sessionId, repoRoot, absProject }));
  }

  async _ensure({ threadId, memberId, sessionId, repoRoot, absProject }) {
    const head = await runGitAsync(repoRoot, ['rev-parse', 'HEAD']);
    check(head.status === 0 && head.stdout.trim(), '当前 Git 仓库尚无提交（无 HEAD），请先完成首次提交再启用独立工作树');
    const baseCommit = head.stdout.trim();

    const all = this._readAll();
    const existing = all.find(
      (w) =>
        w.threadId === threadId &&
        w.memberId === memberId &&
        norm(w.repositoryRoot) === norm(repoRoot) &&
        w.state !== 'removed' &&
        fs.existsSync(w.worktreePath),
    );
    if (existing) {
      if (sessionId && existing.sessionId !== sessionId) {
        return this._save(existing.id, { sessionId });
      }
      return existing;
    }

    const id = uid('wt');
    const shortId = id.slice(3, 11);
    const branch = `tenmor/${shortId}`;
    const wtPath = path.join(this.root, id);
    fs.mkdirSync(this.root, { recursive: true });

    const created = await runGitAsync(repoRoot, ['worktree', 'add', '-b', branch, wtPath, baseCommit], 20000);
    check(created.status === 0, `创建独立工作树失败：${(created.stderr || created.stdout || '').slice(0, 300)}`);

    const binding = {
      id,
      threadId,
      memberId,
      sessionId,
      projectRoot: absProject,
      repositoryRoot: repoRoot,
      worktreePath: wtPath,
      baseCommit,
      branch,
      state: 'active',
      createdAt: now(),
      updatedAt: now(),
    };
    return this._save(id, binding, true);
  }

  /**
   * 刷新工作树脏/净状态与变更文件清单。
   */
  async inspect(id) {
    const wt = check(this.get(id), '工作树记录不存在', 404);
    if (!fs.existsSync(wt.worktreePath)) {
      const row = this._save(id, { state: 'missing' });
      return { ...row, files: [], ahead: 0, dirty: false };
    }
    const [st, rev] = await Promise.all([
      runGitAsync(wt.worktreePath, ['status', '--porcelain=v2', '-z', '--untracked-files=all']),
      runGitAsync(wt.worktreePath, ['rev-list', '--count', `${wt.baseCommit}..HEAD`]),
    ]);
    check(st.status === 0 && rev.status === 0, '无法确认工作树状态，操作已停止', 409);
    const files = parsePorcelainV2Z(st.stdout);
    const ahead = Number(rev.stdout.trim());
    check(Number.isSafeInteger(ahead) && ahead >= 0, '工作树提交状态无效');
    const dirty = files.length > 0 || ahead > 0;
    const state = dirty ? 'dirty' : 'clean';
    const row = wt.state === state ? wt : this._save(id, { state });
    return { ...row, files, ahead, dirty };
  }

  /**
   * 导出工作树相对于基线提交的完整统一 Patch（包含工作区未提交修改和已提交改动；额外列出未跟踪文件）。
   */
  async exportPatch(id) {
    const info = await this.inspect(id);
    check(info.state !== 'missing', '工作树目录已不存在');
    const [diff, names] = await Promise.all([
      runGitAsync(info.worktreePath, [...patchArgs, info.baseCommit, '--'], 15000, 'buffer'),
      runGitAsync(info.worktreePath, ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', info.baseCommit, '--']),
    ]);
    check(diff.status === 0 && names.status === 0, '无法完整导出工作树，请检查 Git 输出或文件大小');
    const files = new Map(info.files.map(f => [f.path, f]));
    // Committed changes are absent from git status but present in the patch.
    for (const name of names.stdout.split('\0').filter(Boolean)) {
      if (!files.has(name)) files.set(name, { path: name, status: 'M' });
    }
    const parts = [diff.stdout];
    for (const u of info.files.filter(f => f.status === '??')) {
      const added = await runGitAsync(info.worktreePath, [...patchArgs, '--no-index', '--', '/dev/null', u.path], 8000, 'buffer');
      check(added.status === 1 && added.stdout.length, '新增文件无法完整导出：' + u.path);
      parts.push(added.stdout);
    }
    const bytes = Buffer.concat(parts);
    const patch = bytes.toString('utf8');
    check(Buffer.from(patch).equals(bytes), '补丁含无法无损导出的非 UTF-8 文本，已停止应用');
    return { id, branch: info.branch, baseCommit: info.baseCommit, files: [...files.values()], ahead: info.ahead, patch };
  }

  /**
   * 预检将工作树 Patch 应用回主工作区是否安全（绝不静默覆盖冲突或用户未保存改动）。
   */
  async previewApply(id) {
    const exported = await this.exportPatch(id);
    return this._checkPatch(exported, false);
  }

  async _checkPatch({ id, patch, files }, apply) {
    const wt = check(this.get(id), '工作树不存在', 404);
    if (!patch) {
      check(!apply, '该工作树暂无可应用的变更');
      return { ok: true, empty: true, conflicts: [], mainDirty: false, files, patch };
    }
    const status = await runGitAsync(wt.repositoryRoot, ['status', '--porcelain=v2', '-z', '--untracked-files=all']);
    check(status.status === 0, '无法确认主工作区状态，已停止预检', 409);
    const mainFiles = parsePorcelainV2Z(status.stdout);
    const key = p => process.platform === 'win32' ? p.toLowerCase() : p;
    const paths = list => list.flatMap(f => [f.path, f.old_path]).filter(Boolean);
    const touched = new Set(paths(files).map(key));
    const overlap = paths(mainFiles).filter(p => touched.has(key(p)));
    const tmpPatch = path.join(this.dataDir, uid('wt-patch') + '.patch');
    // Git context lines may end in a single space. Preserve bytes through check and apply.
    await fsp.writeFile(tmpPatch, patch, { encoding: 'utf8', flag: 'wx' });
    try {
      const chk = await runGitAsync(wt.repositoryRoot, ['apply', '--check', tmpPatch], 12000);
      const error = chk.status === 0 ? '' : (chk.stderr || chk.stdout || '补丁存在冲突').slice(0, 600);
      if (!apply) {
        return { ok: !error && !overlap.length, empty: false, mainDirty: mainFiles.length > 0,
          overlap, error, files, patch: patch.slice(0, 60000), truncated: patch.length > 60000, revision: revisionOf(patch) };
      }
      check(!overlap.length, '主工作区以下文件有改动，禁止自动覆盖：' + overlap.join('、'), 409);
      check(!error, '补丁校验未通过，未修改主工作区：' + error, 409);
      const res = await runGitAsync(wt.repositoryRoot, ['apply', tmpPatch], 15000);
      check(res.status === 0, '应用补丁失败：' + (res.stderr || res.stdout || '').slice(0, 400));
      this._save(id, { state: 'merged' });
      return { ok: true, appliedFiles: files.length };
    } finally {
      await fsp.unlink(tmpPatch).catch(() => {});
    }
  }

  async applyToMain(id, revision) {
    const wt = check(this.get(id), '工作树不存在', 404);
    return serial('apply:' + norm(wt.repositoryRoot), async () => {
      const exported = await this.exportPatch(id);
      check(revision && revision === revisionOf(exported.patch), '补丁已变化，请重新预检后确认', 409);
      return this._checkPatch(exported, true);
    });
  }

  /**
   * 安全清理工作树：若存在未合并修改且未传 force=true，拒绝删除以防数据丢失。
   */
  async remove(id, { force = false } = {}) {
    const info = await this.inspect(id);
    if (info.state !== 'missing' && info.dirty && !force) {
      check(false, '该工作树包含未整合的修改或提交，已拒绝自动清理。请先导出/应用补丁，或确认强制清理。', 409);
    }
    if (fs.existsSync(info.worktreePath)) {
      const args = ['worktree', 'remove', ...(force ? ['--force'] : []), info.worktreePath];
      const rm = await runGitAsync(info.repositoryRoot, args, 15000);
      if (rm.status !== 0 && force) {
        await fsp.rm(info.worktreePath, { recursive: true, force: true }).catch(() => {});
        await runGitAsync(info.repositoryRoot, ['worktree', 'prune']);
      } else {
        check(rm.status === 0, `清理工作树失败：${(rm.stderr || rm.stdout || '').slice(0, 300)}`);
      }
    }
    // 尝试删除临时分支（非强制模式只删已合并分支）
    if (info.branch) {
      await runGitAsync(info.repositoryRoot, ['branch', force ? '-D' : '-d', info.branch]).catch(() => {});
    }
    this._save(id, { state: 'removed' });
    return { ok: true };
  }
}
