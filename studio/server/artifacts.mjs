import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { check, read, write, uid, now, validId } from '../../shared/io.mjs';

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
    write(this.file(threadId), items.slice(-200));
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
    const rel = String(relativePath || '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (!rel || path.isAbsolute(rel) || rel.split('/').includes('..')) return null;
    const baseRoot = path.resolve(rootDir);
    const abs = path.resolve(baseRoot, rel);
    if (!abs.toLowerCase().startsWith(baseRoot.toLowerCase())) return null;
    let stat;
    try {
      stat = fs.statSync(abs);
      if (!stat.isFile()) return null;
    } catch {
      return null;
    }

    const { kind, mime } = classifyFile(abs);
    const hash = quickDigest(abs, stat);
    const items = this.list(threadId);
    let art = items.find((a) => a.relative.toLowerCase() === rel.toLowerCase() && path.resolve(a.root || baseRoot).toLowerCase() === baseRoot.toLowerCase());

    const canSnapshot = stat.size <= SNAPSHOT_MAX_BYTES && (forceSnapshot || ['agent', 'external-edit', 'user'].includes(source));
    let storage = externalRef ? 'external' : (canSnapshot ? 'snapshot' : 'reference');
    let snapshotPath = '';
    if (storage === 'snapshot') {
      const dir = this.snapshotDir(threadId);
      fs.mkdirSync(dir, { recursive: true });
      snapshotPath = path.join(dir, hash + path.extname(abs).toLowerCase());
      if (!fs.existsSync(snapshotPath)) {
        fs.copyFileSync(abs, snapshotPath);
      }
    }

    if (art) {
      const latest = art.versions.at(-1);
      if (latest && latest.hash === hash && latest.bytes === stat.size) {
        art.stale_external = false;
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
    for (const f of files.slice(0, 40)) {
      const rel = path.isAbsolute(f) ? path.relative(rootDir, f) : f;
      const res = this.registerFile(threadId, rootDir, rel, meta);
      if (res?.changed) updated.push(res.artifact);
    }
    return updated;
  }

  /**
   * 外部编辑回流检测：对比已登记产物的磁盘状态（写入稳定检查：比对 size/mtime + 内容摘要）。
   */
  refreshExternalChanges(threadId) {
    const items = this.list(threadId);
    const changed = [];
    for (const art of items) {
      const abs = path.resolve(art.root, art.relative);
      let stat;
      try {
        stat = fs.statSync(abs);
        if (!stat.isFile()) continue;
      } catch {
        continue;
      }
      const latest = art.versions.at(-1);
      if (!latest) continue;
      if (latest.bytes === stat.size && Math.abs(latest.mtime_ms - Math.round(stat.mtimeMs)) < 50) continue;
      // 避免正在被 Word/剪映连续写入的半截文件：修改时间距今不足 400ms 暂标记待稳定
      if (Date.now() - stat.mtimeMs < 400) {
        art.stale_external = true;
        continue;
      }
      const res = this.registerFile(threadId, art.root, art.relative, {
        source: 'external-edit',
        note: '检测到外部应用保存的新版本',
      });
      if (res?.changed) changed.push(res.artifact);
    }
    if (changed.length) this.saveAll(threadId, this.list(threadId));
    return { items: this.list(threadId), changed };
  }

  /**
   * 从托管快照恢复历史版本（仅当该版本为 snapshot 且快照文件存在时允许）。
   */
  restoreVersion(threadId, artifactId, versionId) {
    const art = check(this.get(threadId, artifactId), '产物不存在', 404);
    const ver = check(art.versions.find((v) => v.version_id === versionId), '版本不存在', 404);
    check(ver.recoverable && ver.snapshot_path && fs.existsSync(ver.snapshot_path), '该历史版本仅保留文件引用，无法自动恢复内容', 409);
    const abs = path.resolve(art.root, art.relative);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.copyFileSync(ver.snapshot_path, abs);
    return this.registerFile(threadId, art.root, art.relative, {
      source: 'user',
      note: `恢复至 v${ver.version_no}`,
      forceSnapshot: true,
    });
  }

  /**
   * 扫描工作区文件并合并已登记产物元数据（供产物工作台浏览）。
   */
  scanWorkspace(threadId, rootDirs = [], { limit = 160 } = {}) {
    const registered = this.list(threadId);
    const byKey = new Map(registered.map((a) => [`${path.resolve(a.root).toLowerCase()}::${a.relative.toLowerCase()}`, a]));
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
          const key = `${absRoot.toLowerCase()}::${rel.toLowerCase()}`;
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

  getManifest(threadId) {
    return read(this.manifestFile(threadId), { items: [], note: '', updated_at: '' });
  }

  saveManifest(threadId, { items = [], note = '' } = {}) {
    validId(threadId);
    const clean = (Array.isArray(items) ? items : []).slice(0, 40).map((it, idx) => ({
      order: idx + 1,
      artifact_id: String(it.artifact_id || ''),
      version_id: String(it.version_id || ''),
      version_no: Number(it.version_no || 1) || 1,
      name: String(it.name || '').slice(0, 180),
      relative: String(it.relative || '').replace(/\\/g, '/').slice(0, 500),
      root: String(it.root || ''),
      kind: String(it.kind || 'other'),
      role: String(it.role || '').slice(0, 120),
    })).filter((it) => it.relative);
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
    for (const item of manifest.items) {
      const roleTag = item.role ? ` · 用途：${item.role}` : '';
      lines.push(`${item.order}. [${item.kind}] ${item.relative}（版本 v${item.version_no}${roleTag}）`);
    }
    const note = String(extraNote || manifest.note || '').trim();
    if (note) {
      lines.push('', `编排说明：\n${note}`);
    }
    return lines.join('\n');
  }
}
