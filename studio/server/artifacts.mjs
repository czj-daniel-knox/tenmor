import fs from 'node:fs';
import path from 'node:path';
import { projectFile, projectPath } from './desktop.mjs';
import { createHash } from 'node:crypto';
import { check, read, write, uid, now, validId } from '../../shared/io.mjs';

const pathKey = p => process.platform === 'win32' ? p.toLowerCase() : p;
const SNAPSHOT_MAX_BYTES = 8 * 1024 * 1024; // 超过 8MB 的大媒体走引用模式，避免反复复制

const EXT_INFO = {
  // code
  '.js': ['code', 'text/javascript; charset=utf-8'],
  '.mjs': ['code', 'text/javascript; charset=utf-8'],
  '.cjs': ['code', 'text/javascript; charset=utf-8'],
  '.ts': ['code', 'text/plain; charset=utf-8'],
  '.tsx': ['code', 'text/plain; charset=utf-8'],
  '.jsx': ['code', 'text/plain; charset=utf-8'],
  '.py': ['code', 'text/plain; charset=utf-8'],
  '.cs': ['code', 'text/plain; charset=utf-8'],
  '.go': ['code', 'text/plain; charset=utf-8'],
  '.rs': ['code', 'text/plain; charset=utf-8'],
  '.java': ['code', 'text/plain; charset=utf-8'],
  '.css': ['code', 'text/css; charset=utf-8'],
  '.html': ['code', 'text/html; charset=utf-8'],
  '.json': ['code', 'application/json; charset=utf-8'],
  '.yml': ['code', 'text/plain; charset=utf-8'],
  '.yaml': ['code', 'text/plain; charset=utf-8'],
  '.sql': ['code', 'text/plain; charset=utf-8'],
  '.sh': ['code', 'text/plain; charset=utf-8'],
  '.ps1': ['code', 'text/plain; charset=utf-8'],
  // markdown & tex
  '.md': ['markdown', 'text/markdown; charset=utf-8'],
  '.markdown': ['markdown', 'text/markdown; charset=utf-8'],
  '.mdx': ['markdown', 'text/markdown; charset=utf-8'],
  '.tex': ['markdown', 'text/plain; charset=utf-8'],
  '.latex': ['markdown', 'text/plain; charset=utf-8'],
  '.txt': ['document', 'text/plain; charset=utf-8'],
  // office documents
  '.doc': ['document', 'application/msword'],
  '.docx': ['document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.rtf': ['document', 'application/rtf'],
  // spreadsheet
  '.csv': ['spreadsheet', 'text/csv; charset=utf-8'],
  '.tsv': ['spreadsheet', 'text/tab-separated-values; charset=utf-8'],
  '.xls': ['spreadsheet', 'application/vnd.ms-excel'],
  '.xlsx': ['spreadsheet', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  // pdf
  '.pdf': ['pdf', 'application/pdf'],
  // image
  '.png': ['image', 'image/png'],
  '.jpg': ['image', 'image/jpeg'],
  '.jpeg': ['image', 'image/jpeg'],
  '.webp': ['image', 'image/webp'],
  '.gif': ['image', 'image/gif'],
  '.bmp': ['image', 'image/bmp'],
  '.svg': ['image', 'image/svg+xml'],
  // audio
  '.mp3': ['audio', 'audio/mpeg'],
  '.wav': ['audio', 'audio/wav'],
  '.flac': ['audio', 'audio/flac'],
  '.m4a': ['audio', 'audio/mp4'],
  '.ogg': ['audio', 'audio/ogg'],
  '.aac': ['audio', 'audio/aac'],
  // video
  '.mp4': ['video', 'video/mp4'],
  '.webm': ['video', 'video/webm'],
  '.mov': ['video', 'video/quicktime'],
  '.mkv': ['video', 'video/x-matroska'],
  '.m4v': ['video', 'video/mp4'],
};

export function classifyFile(filePath) {
  const ext = path.extname(filePath || '').toLowerCase();
  const hit = EXT_INFO[ext];
  return hit ? { kind: hit[0], mime: hit[1] } : { kind: 'other', mime: 'application/octet-stream' };
}

function quickDigest(absPath, stat) {
  // 对小文件计算完整 SHA-256；对大文件采用头/中/尾抽样 + 字节数快速指纹，避免阻塞主线程
  const hash = createHash('sha256');
  if (stat.size <= SNAPSHOT_MAX_BYTES) {
    hash.update(fs.readFileSync(absPath));
    return hash.digest('hex').slice(0, 24);
  }
  const fd = fs.openSync(absPath, 'r');
  try {
    const chunk = Buffer.alloc(65536);
    const offsets = [0, Math.floor(stat.size / 2), Math.max(0, stat.size - 65536)];
    for (const off of offsets) {
      const n = fs.readSync(fd, chunk, 0, chunk.length, off);
      if (n > 0) hash.update(chunk.subarray(0, n));
    }
    hash.update(String(stat.size));
  } finally {
    fs.closeSync(fd);
  }
  return 'ref-' + hash.digest('hex').slice(0, 20);
}

export class ArtifactStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.onChange = null;
  }

  file(threadId) {
    return path.join(this.dataDir, 'runs', validId(threadId), 'artifacts.json');
  }

  manifestFile(threadId) {
    return path.join(this.dataDir, 'runs', validId(threadId), 'manifest.json');
  }

  snapshotDir(threadId) {
    return path.join(this.dataDir, 'runs', validId(threadId), 'snapshots');
  }

  list(threadId) {
    return read(this.file(threadId), []);
  }

  get(threadId, artifactId) {
    return this.list(threadId).find((a) => a.id === artifactId) || null;
  }

  saveAll(threadId, items) {
    write(this.file(threadId), items.slice(0, 200));
    return items;
  }

  /**
   * 将工作区内单个文件登记或更新为确定版本（自动区分托管快照与大文件引用）。
   */
  registerFile(threadId, rootDir, relativePath, {
    source = 'workspace',
    runId = '',
    taskId = '',
    memberName = '',
    note = '',
    externalRef = '',
    forceSnapshot = false,
  } = {}) {
    validId(threadId);
    const baseRoot = path.resolve(rootDir);
    let abs, stat;
    try {
      abs = projectFile(baseRoot, relativePath);
      stat = fs.statSync(abs);
      if (!stat.isFile()) return null;
    } catch {
      return null;
    }

    const realRoot = fs.realpathSync.native(baseRoot);
    const rel = path.relative(realRoot, abs).replace(/\\/g, '/');
    const { kind, mime } = classifyFile(abs);
    const hash = quickDigest(abs, stat);
    const items = this.list(threadId);
    let art = items.find(a => pathKey(a.relative) === pathKey(rel) && pathKey(path.resolve(a.root)) === pathKey(baseRoot));
    if (art?.real_root && pathKey(art.real_root) !== pathKey(realRoot)) return null;

    const canSnapshot = stat.size <= SNAPSHOT_MAX_BYTES && (forceSnapshot || ['agent', 'external-edit', 'user'].includes(source));
    let storage = externalRef ? 'external' : (canSnapshot ? 'snapshot' : 'reference');
    let snapshotPath = '';
    if (storage === 'snapshot') {
      const dir = this.snapshotDir(threadId);
      const name = hash + path.extname(abs).toLowerCase();
      snapshotPath = projectPath(this.dataDir, path.relative(this.dataDir, path.join(dir, name)), { createParents: true });
      if (!fs.existsSync(snapshotPath)) fs.copyFileSync(abs, snapshotPath, fs.constants.COPYFILE_EXCL);
    }

    if (art) {
      const latest = art.versions.at(-1);
      if (latest && latest.hash === hash && latest.bytes === stat.size) {
        // 预览登记的引用在用户明确登记时升级为可恢复快照，保留版本 ID。
        const upgrade = snapshotPath && latest.storage === 'reference';
        if (upgrade || art.stale_external || latest.mtime_ms !== Math.round(stat.mtimeMs)) {
          if (upgrade) Object.assign(latest, { storage, snapshot_path: snapshotPath, recoverable: true });
          latest.mtime_ms = Math.round(stat.mtimeMs);
          art.stale_external = false;
          this.saveAll(threadId, items);
        }
        return { artifact: art, changed: false };
      }
      // 旧版如果是纯引用模式，在原件变更后明确标记为不可恢复，绝不制造虚假可回滚历史
      for (const prev of art.versions) {
        if (prev.storage === 'reference') prev.recoverable = false;
      }
      const nextNo = (art.versions.at(-1)?.version_no || 0) + 1;
      const ver = {
        version_id: uid('ver'),
        version_no: nextNo,
        storage,
        hash,
        bytes: stat.size,
        mtime_ms: Math.round(stat.mtimeMs),
        ...(snapshotPath ? { snapshot_path: snapshotPath } : {}),
        recoverable: storage === 'snapshot',
        ...(externalRef ? { external_ref: externalRef } : {}),
        source,
        ...(runId ? { source_run_id: runId } : {}),
        ...(taskId ? { source_task_id: taskId } : {}),
        ...(memberName ? { source_member_name: memberName } : {}),
        ...(note ? { note: String(note).slice(0, 300) } : {}),
        created_at: now(),
      };
      art.versions = [...art.versions, ver].slice(-30);
      art.current_version_id = ver.version_id;
      art.kind = kind;
      art.mime = mime;
      art.stale_external = false;
      art.updated_at = ver.created_at;
      this.saveAll(threadId, items);
      this.onChange?.(threadId, art);
      return { artifact: art, version: ver, changed: true };
    }

    const ver = {
      version_id: uid('ver'),
      version_no: 1,
      storage,
      hash,
      bytes: stat.size,
      mtime_ms: Math.round(stat.mtimeMs),
      ...(snapshotPath ? { snapshot_path: snapshotPath } : {}),
      recoverable: storage === 'snapshot',
      ...(externalRef ? { external_ref: externalRef } : {}),
      source,
      ...(runId ? { source_run_id: runId } : {}),
      ...(taskId ? { source_task_id: taskId } : {}),
      ...(memberName ? { source_member_name: memberName } : {}),
      ...(note ? { note: String(note).slice(0, 300) } : {}),
      created_at: now(),
    };
    art = {
      id: uid('art'),
      thread_id: threadId,
      name: path.basename(abs),
      relative: rel,
      root: baseRoot,
      real_root: realRoot,
      kind,
      mime,
      current_version_id: ver.version_id,
      versions: [ver],
      stale_external: false,
      pinned_manifest: false,
      created_at: ver.created_at,
      updated_at: ver.created_at,
    };
    items.unshift(art);
    this.saveAll(threadId, items);
    return { artifact: art, version: ver, changed: true };
  }

  syncTouchedFiles(threadId, rootDir, files = [], meta = {}) {
    const updated = [];
    const roots = Array.isArray(rootDir) ? rootDir : [rootDir];
    for (const f of files.slice(0, 40)) {
      if (!f || typeof f !== 'string') continue;
      for (const root of roots) {
        const rel = path.isAbsolute(f) ? path.relative(root, f) : f;
        const res = this.registerFile(threadId, root, rel, meta);
        if (!res) continue;
        updated.push(res.artifact);
        break;
      }
    }
    return updated;
  }

  /**
   * 外部编辑回流检测：对比已登记产物的磁盘状态（写入稳定检查：比对 size/mtime + 内容摘要）。
   */
  refreshExternalChanges(threadId) {
    const items = this.list(threadId);
    const changed = [];
    const pending = new Set();
    for (const art of items) {
      let stat;
      try {
        stat = fs.statSync(projectFile(art.root, art.relative));
      } catch {
        if (!art.stale_external) pending.add(art.id);
        continue;
      }
      const latest = art.versions.at(-1);
      if (!latest) continue;
      if (latest.bytes === stat.size && latest.mtime_ms === Math.round(stat.mtimeMs) && !art.stale_external) continue;
      // 避免正在被 Word/剪映连续写入的半截文件：修改时间距今不足 400ms 暂标记待稳定
      if (Date.now() - stat.mtimeMs < 400 && stat.mtimeMs <= Date.now()) {
        if (!art.stale_external) pending.add(art.id);
        continue;
      }
      const res = this.registerFile(threadId, art.root, art.relative, {
        source: 'external-edit',
        note: '检测到外部应用保存的新版本',
      });
      if (res?.changed) changed.push(res.artifact);
    }
    const current = this.list(threadId);
    if (pending.size) {
      for (const art of current) {
        if (!pending.has(art.id)) continue;
        art.stale_external = true;
        this.onChange?.(threadId, art);
      }
      this.saveAll(threadId, current);
    }
    return { items: current, changed };
  }

  /**
   * 从托管快照恢复历史版本（仅当该版本为 snapshot 且快照文件存在时允许）。
   * 恢复前强制检查工作区是否存在尚未登记的外部修改：如有，必须先自动备份为快照，备份失败则拒绝覆盖。
   */
  restoreVersion(threadId, artifactId, versionId) {
    const art = check(this.get(threadId, artifactId), '产物不存在', 404);
    const ver = check(art.versions.find((v) => v.version_id === versionId), '版本不存在', 404);
    check(ver.recoverable && ver.snapshot_path && fs.existsSync(ver.snapshot_path), '该历史版本仅保留文件引用，无法自动恢复内容', 409);
    check(ver.storage === 'snapshot' && (!art.real_root || pathKey(fs.realpathSync.native(art.root)) === pathKey(art.real_root)), '原工作区已变更', 409);
    const dir = this.snapshotDir(threadId);
    const expected = path.join(dir, ver.hash + path.extname(art.relative).toLowerCase());
    check(pathKey(expected) === pathKey(ver.snapshot_path), '快照路径无效', 409);
    const snapshot = projectFile(this.dataDir, path.relative(this.dataDir, expected));
    const stat = fs.statSync(snapshot);
    check(stat.size === ver.bytes && quickDigest(snapshot, stat) === ver.hash, '快照内容已改变', 409);
    const abs = projectPath(art.root, art.relative, { createParents: true });

    // P0 保护：若当前磁盘存在尚未登记或尚未做快照的内容，恢复前必须先落盘备份快照，防止覆盖丢失用户外部修改
    let backedUpVersion = null;
    if (fs.existsSync(abs)) {
      const curStat = fs.statSync(abs);
      if (curStat.isFile()) {
        const curHash = quickDigest(abs, curStat);
        const latestVer = art.versions.at(-1);
        const alreadySnapshotted = latestVer && latestVer.hash === curHash && latestVer.bytes === curStat.size
          && latestVer.storage === 'snapshot' && latestVer.snapshot_path && fs.existsSync(latestVer.snapshot_path);
        if (!alreadySnapshotted) {
          check(curStat.size <= SNAPSHOT_MAX_BYTES, '当前工作区存在超大未登记修改（超过 8MB 无法自动备份），请先手动另存后再恢复历史版本', 409);
          const backup = this.registerFile(threadId, art.root, art.relative, {
            source: 'external-edit',
            note: `恢复至 v${ver.version_no} 前自动备份的当前工作区内容`,
            forceSnapshot: true,
          });
          const bVer = backup?.artifact?.versions?.at(-1);
          check(bVer?.storage === 'snapshot' && bVer?.snapshot_path && fs.existsSync(bVer.snapshot_path), '恢复前自动备份当前内容失败，已中止覆盖以保护工作区文件', 500);
          backedUpVersion = bVer;
        }
      }
    }

    // 原子替换，避免沿目标硬链接覆盖其他文件。
    const temp = path.join(path.dirname(abs), uid('restore'));
    fs.copyFileSync(snapshot, temp, fs.constants.COPYFILE_EXCL);
    try { fs.renameSync(temp, abs); }
    finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
    const restored = this.registerFile(threadId, art.root, art.relative, {
      source: 'user',
      note: `恢复至 v${ver.version_no}`,
      forceSnapshot: true,
    });
    if (restored?.artifact) {
      this.onChange?.(threadId, restored.artifact);
    }
    return { ...restored, backed_up_version: backedUpVersion };
  }

  /**
   * 扫描工作区文件并合并已登记产物元数据（供产物工作台浏览）。
   */
  scanWorkspace(threadId, rootDirs = [], { limit = 160 } = {}) {
    const registered = this.list(threadId);
    const byKey = new Map(registered.map((a) => [`${pathKey(path.resolve(a.root))}::${pathKey(a.relative)}`, a]));
    const skip = new Set(['.git', 'node_modules', 'dist', 'build', 'bin', 'obj', 'cache', '.next', '.venv', '__pycache__', 'temp', 'logs']);
    const discovered = [];

    for (const rootDir of rootDirs) {
      if (!rootDir || !fs.existsSync(rootDir)) continue;
      const absRoot = path.resolve(rootDir);
      const walk = (dir, depth = 0) => {
        if (depth > 4 || discovered.length >= limit) return;
        let entries;
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const ent of entries) {
          if (discovered.length >= limit) break;
          if (ent.name.startsWith('.') && ent.name !== '.env.example') continue;
          if (ent.isDirectory()) {
            if (!skip.has(ent.name.toLowerCase())) walk(path.join(dir, ent.name), depth + 1);
            continue;
          }
          if (!ent.isFile()) continue;
          const full = path.join(dir, ent.name);
          const rel = path.relative(absRoot, full).replace(/\\/g, '/');
          const key = `${pathKey(absRoot)}::${pathKey(rel)}`;
          if (byKey.has(key)) continue;
          let stat;
          try {
            stat = fs.statSync(full);
          } catch {
            continue;
          }
          const { kind, mime } = classifyFile(full);
          discovered.push({
            id: '',
            thread_id: threadId,
            name: ent.name,
            relative: rel,
            root: absRoot,
            kind,
            mime,
            bytes: stat.size,
            mtime_ms: Math.round(stat.mtimeMs),
            unregistered: true,
          });
        }
      };
      walk(absRoot, 0);
    }

    return {
      registered,
      workspace: discovered.sort((a, b) => (b.mtime_ms || 0) - (a.mtime_ms || 0)),
      manifest: this.getManifest(threadId),
    };
  }

  // 签收和派单都要在使用时复核磁盘内容，不能只信缓存的版本号。
  verifyVersion(art, versionId) {
    const ver = check(art.versions.find(v => v.version_id === versionId), '素材版本不存在', 409);
    let file;
    try {
      file = projectFile(art.root, art.relative);
      const stat = fs.statSync(file);
      if (stat.size === ver.bytes && quickDigest(file, stat) === ver.hash) return file;
    } catch {}
    check(false, '产物已变化或无法读取，请先刷新并核对版本', 409);
  }

  getManifest(threadId) {
    return read(this.manifestFile(threadId), { items: [], note: '', updated_at: '' });
  }

  saveManifest(threadId, { items = [], note = '' } = {}) {
    validId(threadId);
    check(Array.isArray(items) && items.length <= 40, '素材清单最多包含 40 项');
    const registered = this.list(threadId);
    const clean = items.map((it, idx) => {
      const art = check(registered.find(a => a.id === it?.artifact_id), '清单产物不存在', 409);
      const ver = check(art.versions.find(v => v.version_id === (it.version_id || art.current_version_id)), '素材版本不存在', 409);
      check((!it.relative || it.relative === art.relative) && (!it.root || pathKey(it.root) === pathKey(art.root)), '清单路径与登记产物不符', 409);
      return {
        order: idx + 1, artifact_id: art.id, version_id: ver.version_id, version_no: ver.version_no,
        name: art.name, relative: art.relative, root: art.root, kind: art.kind,
        role: String(it.role || '').slice(0, 120),
      };
    });
    const next = { items: clean, note: String(note || '').slice(0, 2000), updated_at: now() };
    write(this.manifestFile(threadId), next);
    return next;
  }

  formatManifestPrompt(threadId, { extraNote = '' } = {}) {
    const manifest = this.getManifest(threadId);
    check(manifest.items.length, '素材清单为空，请先在产物工作台勾选要编排的文件');
    const lines = [
      '请基于以下编排好的素材清单与指定版本继续完成任务：',
      '',
    ];
    const registered = this.list(threadId);
    for (const item of manifest.items) {
      const art = check(registered.find(a => a.id === item.artifact_id), '素材已移除', 409);
      const ver = art.versions.find(v => v.version_id === item.version_id);
      check(ver && art.relative === item.relative && art.root === item.root, '素材版本或路径已失效', 409);
      const file = this.verifyVersion(art, ver.version_id);
      const roleTag = item.role ? ` · 用途：${item.role}` : '';
      lines.push(`${item.order}. [${art.kind}] ${file}（版本 v${ver.version_no}${roleTag}）`);
    }
    const note = String(extraNote || manifest.note || '').trim();
    if (note) {
      lines.push('', `编排说明：\n${note}`);
    }
    return lines.join('\n');
  }
}
