import path from 'node:path';
import { uid, now, check, validId, read, write } from '../../shared/io.mjs';

// 多模态审阅批注管理：兼容代码行级批注，并扩展支持 6 类跨媒体统一锚点（文本/画面区域/音视频时间段/PDF页区/表格区间/整体意见）

const VALID_STATUS = new Set(['open', 'sent', 'responded', 'resolved']);
const VALID_SIDE = new Set(['new', 'old', 'context']);
const VALID_ANCHOR_TYPES = new Set(['text-range', 'region', 'time-range', 'page-region', 'cell-range', 'whole']);

function formatTimeSec(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function normalizeAnchor(raw, fallbackStart, fallbackEnd, fallbackSide) {
  if (!raw || typeof raw !== 'object' || !VALID_ANCHOR_TYPES.has(raw.type)) {
    return { type: 'text-range', start_line: fallbackStart, end_line: fallbackEnd, side: fallbackSide };
  }
  for (const key of ['x', 'y', 'w', 'h', 'page', 'start_line', 'end_line', 'start_sec', 'end_sec']) {
    if (raw[key] != null) check(Number.isFinite(Number(raw[key])), '无效的批注坐标');
  }
  switch (raw.type) {
    case 'text-range': {
      const s = Math.max(1, Math.min(1e7, Math.floor(Number(raw.start_line)) || fallbackStart));
      const e = Math.max(s, Math.min(1e7, Math.floor(Number(raw.end_line)) || fallbackEnd));
      return { type: 'text-range', start_line: s, end_line: e, side: VALID_SIDE.has(raw.side) ? raw.side : fallbackSide };
    }
    case 'time-range': {
      const s = Math.max(0, Number(raw.start_sec) || 0);
      const e = Math.max(s, Number(raw.end_sec) || s);
      return { type: 'time-range', start_sec: Number(s.toFixed(2)), end_sec: Number(e.toFixed(2)) };
    }
    case 'region': {
      const px = raw.unit === 'px';
      const clamp = (v, min, max) => Number(Math.max(min, Math.min(max, Number(v || 0))).toFixed(1));
      const bound = px ? Number.MAX_SAFE_INTEGER : 100;
      const x = clamp(raw.x, 0, bound - 1), y = clamp(raw.y, 0, bound - 1);
      return { type: 'region', x, y, w: clamp(raw.w, 1, bound - x), h: clamp(raw.h, 1, bound - y), unit: px ? 'px' : 'percent' };
    }
    case 'page-region': {
      if (raw.w != null || raw.h != null) check(raw.w > 0 && raw.h > 0 && (raw.x ?? 0) >= 0 && (raw.y ?? 0) >= 0, '无效的页面选区');
      return {
        type: 'page-region',
        page: Math.max(1, Math.min(10000, Math.floor(Number(raw.page)) || 1)),
        ...(raw.w ? { x: Number(raw.x || 0), y: Number(raw.y || 0), w: Number(raw.w || 0), h: Number(raw.h || 0) } : {}),
      };
    }
    case 'cell-range': {
      return {
        type: 'cell-range',
        sheet: String(raw.sheet || '').trim().slice(0, 64),
        range: String(raw.range || 'A1').trim().slice(0, 64),
      };
    }
    case 'whole':
    default: {
      const label = String(raw.label || '').trim().slice(0, 80);
      return label ? { type: 'whole', label } : { type: 'whole' };
    }
  }
}

export function describeAnchor(item) {
  const a = item.anchor;
  if (!a || a.type === 'text-range') {
    const s = a?.start_line || item.start_line || 1;
    const e = a?.end_line || item.end_line || s;
    return s === e ? `L${s}` : `L${s}-L${e}`;
  }
  if (a.type === 'time-range') {
    return a.start_sec === a.end_sec
      ? `时间点 ${formatTimeSec(a.start_sec)}`
      : `时间段 ${formatTimeSec(a.start_sec)}–${formatTimeSec(a.end_sec)}`;
  }
  if (a.type === 'region') {
    const u = a.unit === 'px' ? 'px' : '%';
    return `画面区域 (${a.x}${u}, ${a.y}${u}, ${a.w}${u}×${a.h}${u})`;
  }
  if (a.type === 'page-region') {
    return `第 ${a.page} 页` + (a.w ? ` (${a.x}, ${a.y}, ${a.w}×${a.h})` : '');
  }
  if (a.type === 'cell-range') {
    return `${a.sheet ? a.sheet + '!' : ''}${a.range}`;
  }
  return a.label || '整体意见';
}

export class ReviewStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
  }

  file(threadId) {
    return path.join(this.dataDir, 'runs', validId(threadId), 'annotations.json');
  }

  list(threadId) {
    return read(this.file(threadId), []);
  }

  add(threadId, input = {}) {
    validId(threadId);
    const file = String(input.file || '').replace(/\\/g, '/');
    check(file && file.length <= 500 && !file.startsWith('/') && !file.includes(':') && !file.split('/').includes('..') && !/[\x00-\x1f]/.test(file), '批注文件路径无效');
    const comment = String(input.comment || '').trim();
    check(comment && comment.length <= 8000, '请输入 1 到 8000 个字符的批注内容');
    const start = Math.max(1, Math.min(1e7, Math.floor(Number(input.start_line)) || 1));
    const end = Math.max(start, Math.min(1e7, Math.floor(Number(input.end_line)) || start));
    const side = VALID_SIDE.has(input.side) ? input.side : 'new';
    const anchor = normalizeAnchor(input.anchor, start, end, side);
    const item = {
      id: uid('ann'),
      thread_id: threadId,
      file,
      artifact_id: String(input.artifact_id || '').slice(0, 64),
      version_id: String(input.version_id || '').slice(0, 64),
      anchor,
      side: anchor.side || side,
      start_line: anchor.type === 'text-range' ? anchor.start_line : start,
      end_line: anchor.type === 'text-range' ? anchor.end_line : end,
      snippet: String(input.snippet || '').slice(0, 2400),
      comment,
      base_head: String(input.base_head || '').slice(0, 64),
      root: String(input.root || ''),
      worktree_id: String(input.worktree_id || '').slice(0, 64),
      target_member_id: String(input.target_member_id || '').slice(0, 64),
      source_task_id: String(input.source_task_id || '').slice(0, 64),
      rework_run_id: '',
      status: 'open',
      created_at: now(),
      updated_at: now(),
    };
    const items = this.list(threadId);
    items.push(item);
    write(this.file(threadId), items.slice(-300));
    return item;
  }

  update(threadId, annId, patch = {}) {
    validId(threadId);
    const items = this.list(threadId);
    const item = check(items.find((x) => x.id === annId), '批注不存在', 404);
    if (patch.comment !== undefined) {
      const comment = String(patch.comment || '').trim();
      check(comment && comment.length <= 8000, '批注内容不能为空或过长');
      item.comment = comment;
    }
    if (patch.status !== undefined) {
      check(VALID_STATUS.has(patch.status), '批注状态无效');
      item.status = patch.status;
    }
    if (patch.rework_run_id !== undefined) item.rework_run_id = String(patch.rework_run_id || '');
    if (patch.target_member_id !== undefined) item.target_member_id = String(patch.target_member_id || '');
    item.updated_at = now();
    write(this.file(threadId), items);
    return item;
  }

  remove(threadId, annId) {
    validId(threadId);
    const items = this.list(threadId);
    const next = items.filter((x) => x.id !== annId);
    write(this.file(threadId), next);
    return { ok: true, count: next.length };
  }

  markSent(threadId, ids = [], { runId = '', targetMemberId = '' } = {}) {
    validId(threadId);
    const set = new Set(ids);
    const items = this.list(threadId);
    const ts = now();
    for (const item of items) {
      if (!set.has(item.id)) continue;
      item.status = 'sent';
      item.rework_run_id = runId || item.rework_run_id;
      if (targetMemberId) item.target_member_id = targetMemberId;
      item.updated_at = ts;
    }
    write(this.file(threadId), items);
    return items.filter((x) => set.has(x.id));
  }

  markRespondedByRun(threadId, runId) {
    if (!runId) return;
    const items = this.list(threadId);
    let dirty = false;
    const ts = now();
    for (const item of items) {
      if (item.rework_run_id === runId && item.status === 'sent') {
        item.status = 'responded';
        item.updated_at = ts;
        dirty = true;
      }
    }
    if (dirty) write(this.file(threadId), items);
    return dirty;
  }
}

/**
 * 将多条代码/文档/图片/音视频审阅批注组装为带精确版本与定位锚点的结构化返工指令。
 * @param {any[]} [annotations]
 * @param {{ extraNote?: string, currentHead?: string, artifactVersions?: Map<string, string> | null }} [options]
 */
export function formatReviewBatchPrompt(annotations = [], { extraNote = '', currentHead = '', artifactVersions = null } = {}) {
  const grouped = new Map();
  for (const a of annotations) {
    if (!grouped.has(a.file)) grouped.set(a.file, []);
    grouped.get(a.file).push(a);
  }
  const hasNonText = annotations.some((a) => a.anchor && a.anchor.type !== 'text-range');
  const blocks = [
    hasNonText
      ? '请依据以下审阅批注（含定位锚点与意见）完成对应产物的修订，逐条回应并交付更新后的文件：'
      : '请依据以下逐行代码审阅批注完成修订，逐条回应并自跑相关验证：',
  ];
  if (extraNote && extraNote.trim()) {
    blocks.push(`整体补充说明：\n${extraNote.trim()}`);
  }
  let idx = 1;
  for (const [file, list] of grouped) {
    const lines = [`### 文件：${file}`];
    for (const item of list) {
      const loc = describeAnchor(item);
      const staleHead = currentHead && item.base_head && currentHead !== item.base_head;
      const latestVerId = artifactVersions?.get(item.artifact_id);
      const staleVer = latestVerId && item.version_id && latestVerId !== item.version_id;
      const stale = staleVer
        ? '（注意：批注基于旧版本创建，产物已更新，请先核对当前版本位置）'
        : staleHead
          ? '（注意：批注创建后 HEAD 已变更，请先核对上下文行）'
          : '';
      const sep = !item.anchor || item.anchor.type === 'text-range' ? ':' : ' · ';
      lines.push(`${idx++}. [${file}${sep}${loc}]${stale}\n   意见：${item.comment}`);
      if (item.snippet) {
        lines.push(`   锚定片段：\n\`\`\`\n${item.snippet}\n\`\`\``);
      }
    }
    blocks.push(lines.join('\n'));
  }
  return blocks.join('\n\n');
}
