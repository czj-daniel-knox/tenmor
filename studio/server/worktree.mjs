import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { uid, now, check, validId, read, write } from '../../shared/io.mjs';
import { runGitAsync, parsePorcelainV2Z } from './workspace-index.mjs';

// 统一 Git Worktree 隔离层：由 Tenmor 调度层统一创建、绑定成员会话、安全校验与 Patch 回写

const norm = (p) => path.resolve(String(p || '')).replace(/[\\/]+$/, '').toLowerCase();

export class WorktreeManager {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.root = path.join(dataDir, 'worktrees');
    this.file = path.join(dataDir, 'worktrees.json');
  }

  _readAll() {
    return read(this.file, []);
  }

  _writeAll(items) {
    return write(this.file, items);
  }

  list(threadId = '') {
    const all = this._readAll();
    return threadId ? all.filter((w) => w.threadId === threadId && w.state !== 'removed') : all.filter((w) => w.state !== 'removed');
  }

  get(id) {
    return this._readAll().find((w) => w.id === id) || null;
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
        existing.sessionId = sessionId;
        existing.updatedAt = now();
        this._writeAll(all);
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
    all.push(binding);
    this._writeAll(all);
    return binding;
  }

  /**
   * 刷新工作树脏/净状态与变更文件清单。
   */
  async inspect(id) {
    const all = this._readAll();
    const wt = check(all.find((w) => w.id === id), '工作树记录不存在', 404);
    if (!fs.existsSync(wt.worktreePath)) {
      wt.state = 'missing';
      wt.updatedAt = now();
      this._writeAll(all);
      return { ...wt, files: [], ahead: 0, dirty: false };
    }
    const [st, rev] = await Promise.all([
      runGitAsync(wt.worktreePath, ['status', '--porcelain=v2', '-z', '--untracked-files=all']),
      runGitAsync(wt.worktreePath, ['rev-list', '--count', `${wt.baseCommit}..HEAD`]),
    ]);
    const files = st.status === 0 ? parsePorcelainV2Z(st.stdout) : [];
    const ahead = rev.status === 0 ? Number(rev.stdout.trim()) || 0 : 0;
    const dirty = files.length > 0 || ahead > 0;
    wt.state = dirty ? 'dirty' : 'clean';
    wt.updatedAt = now();
    this._writeAll(all);
    return { ...wt, files, ahead, dirty };
  }

  /**
   * 导出工作树相对于基线提交的完整统一 Patch（包含工作区未提交修改和已提交改动；额外列出未跟踪文件）。
   */
  async exportPatch(id) {
    const info = await this.inspect(id);
    check(info.state !== 'missing', '工作树目录已不存在');
    const diffRes = await runGitAsync(info.worktreePath, ['diff', '--no-ext-diff', '--no-textconv', info.baseCommit], 15000);
    let patch = diffRes.status === 0 ? diffRes.stdout : '';
    const untracked = info.files.filter((f) => f.status === '??');
    for (const u of untracked) {
      const noIdx = await runGitAsync(info.worktreePath, ['diff', '--no-index', '--', '/dev/null', u.path], 8000);
      // git diff --no-index 有差异时退出码为 1，stdout 为有效 patch
      if (noIdx.stdout) {
        patch += (patch && !patch.endsWith('\n') ? '\n' : '') + noIdx.stdout;
      }
    }
    return {
      id: info.id,
      branch: info.branch,
      baseCommit: info.baseCommit,
      files: info.files,
      ahead: info.ahead,
      patch: patch.trim(),
    };
  }

  /**
   * 预检将工作树 Patch 应用回主工作区是否安全（绝不静默覆盖冲突或用户未保存改动）。
   */
  async previewApply(id) {
    const exported = await this.exportPatch(id);
    const wt = check(this.get(id), '工作树不存在', 404);
    if (!exported.patch) {
      return { ok: true, empty: true, conflicts: [], mainDirty: false, files: exported.files, patch: '' };
    }
    const mainSt = await runGitAsync(wt.repositoryRoot, ['status', '--porcelain=v2', '-z']);
    const mainFiles = mainSt.status === 0 ? parsePorcelainV2Z(mainSt.stdout) : [];
    const tmpPatch = path.join(this.dataDir, `wt-check-${Date.now().toString(36)}.patch`);
    await fsp.writeFile(tmpPatch, exported.patch + '\n', 'utf8');
    try {
      const chk = await runGitAsync(wt.repositoryRoot, ['apply', '--check', tmpPatch], 12000);
      const touched = new Set(exported.files.map((f) => f.path));
      const overlap = mainFiles.filter((f) => touched.has(f.path)).map((f) => f.path);
      return {
        ok: chk.status === 0 && overlap.length === 0,
        empty: false,
        mainDirty: mainFiles.length > 0,
        overlap,
        error: chk.status === 0 ? '' : (chk.stderr || chk.stdout || '补丁存在冲突').slice(0, 600),
        files: exported.files,
        patch: exported.patch.slice(0, 60000),
      };
    } finally {
      await fsp.unlink(tmpPatch).catch(() => {});
    }
  }

  /**
   * 经用户确认后将工作树 Patch 安全应用回主工作区（应用前强校验 --check 且禁止覆盖主目录脏文件）。
   */
  async applyToMain(id) {
    const preview = await this.previewApply(id);
    check(!preview.empty, '该工作树暂无可应用的变更');
    check(preview.overlap.length === 0, `主工作区以下文件存在未提交修改，禁止自动覆盖：${preview.overlap.join('、')}`, 409);
    check(preview.ok, `补丁校验未通过，未修改主工作区：${preview.error}`, 409);

    const exported = await this.exportPatch(id);
    const wt = check(this.get(id), '工作树不存在', 404);
    const tmpPatch = path.join(this.dataDir, `wt-apply-${Date.now().toString(36)}.patch`);
    await fsp.writeFile(tmpPatch, exported.patch + '\n', 'utf8');
    try {
      const res = await runGitAsync(wt.repositoryRoot, ['apply', tmpPatch], 15000);
      check(res.status === 0, `应用补丁失败：${(res.stderr || res.stdout || '').slice(0, 400)}`);
      const all = this._readAll();
      const target = all.find((w) => w.id === id);
      if (target) {
        target.state = 'merged';
        target.updatedAt = now();
        this._writeAll(all);
      }
      return { ok: true, appliedFiles: exported.files.length };
    } finally {
      await fsp.unlink(tmpPatch).catch(() => {});
    }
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
    const all = this._readAll();
    const target = all.find((w) => w.id === id);
    if (target) {
      target.state = 'removed';
      target.updatedAt = now();
      this._writeAll(all);
    }
    return { ok: true };
  }
}
