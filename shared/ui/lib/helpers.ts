import type { Connection, ModelOption, Participant, StudioConfig, Thread } from '../types.ts';

const PREF_PREFIX = 'collab2.';

export function savedPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREF_PREFIX + key);
    if (raw == null) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function savePref(key: string, value: unknown): void {
  try {
    if (value == null) localStorage.removeItem(PREF_PREFIX + key);
    else localStorage.setItem(PREF_PREFIX + key, JSON.stringify(value));
  } catch {}
}

export function baseName(p?: string | null): string {
  return String(p || '').split(/[\\/]/).filter(Boolean).pop() || '工作区';
}

export function samePath(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const norm = (s: string) => s.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return norm(a) === norm(b);
}

export function isUnassignedThread(config: StudioConfig, thread?: Thread | null): boolean {
  if (!thread) return true;
  if (typeof thread.unassigned === 'boolean') return thread.unassigned;
  const appWs = config?.app_workspace;
  if (!appWs || !thread.workspace) return false;
  if (samePath(thread.workspace, appWs)) return true;
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return norm(thread.workspace).startsWith(norm(appWs) + '/rooms/');
}

export function workspaceDirsOf(config: StudioConfig, thread?: Thread | null): string[] {
  if (isUnassignedThread(config, thread)) return [];
  const raw = Array.isArray(thread?.workspaces) && thread.workspaces.length
    ? thread.workspaces
    : (thread?.workspace ? [thread.workspace] : []);
  return raw.filter(Boolean);
}

export function workspaceLabelOf(config: StudioConfig, thread?: Thread | null): string {
  if (isUnassignedThread(config, thread)) return '无项目归属';
  if (thread?.project_name) return thread.project_name;
  const dirs = workspaceDirsOf(config, thread);
  if (dirs.length > 1) return `${baseName(dirs[0])} +${dirs.length - 1}`;
  return baseName(dirs[0] || config?.default_workspace);
}

export function parentDirOf(filePath: string): string {
  const clean = String(filePath || '').replace(/[\\/]+$/, '');
  const idx = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
  return idx > 0 ? clean.slice(0, idx) : '';
}

export function dedupPaths(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list || []) {
    const v = String(raw || '').trim();
    if (!v) continue;
    const low = v.replace(/[\\/]+$/, '').toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    out.push(v);
  }
  return out;
}

export function stripMdPreview(t?: string | null): string {
  return String(t || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/(^|\s)#{1,6}\s+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function elapsed(start?: string | null, end?: string | null): string {
  if (!start) return '';
  const endMs = end ? new Date(end).getTime() : Date.now();
  const n = Math.max(0, Math.floor((endMs - new Date(start).getTime()) / 1000));
  if (n < 60) return `${n} 秒`;
  if (n < 3600) return `${Math.floor(n / 60)} 分 ${n % 60} 秒`;
  return `${Math.floor(n / 3600)} 时 ${Math.floor(n / 60) % 60} 分`;
}

export function shortTime(d?: string | null): string {
  if (!d) return '';
  return new Date(d).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function whenText(d?: string | null): string {
  if (!d) return '';
  const n = Math.floor((Date.now() - new Date(d).getTime()) / 60000);
  if (n < 1) return '刚刚';
  if (n < 60) return `${n} 分钟前`;
  if (n < 1440) return `${Math.floor(n / 60)} 小时前`;
  return new Date(d).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

export function shortAge(d?: string | null): string {
  if (!d) return '';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 60000));
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 14) return `${days}d`;
  const dt = new Date(d);
  return `${dt.getMonth() + 1}/${dt.getDate()}`;
}

export function formatCardTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}月${day}日, ${hh}:${mm}`;
}

export function formatBytes(n?: number | null): string {
  const num = Number(n || 0);
  if (num >= 1048576) return `${(num / 1048576).toFixed(1)} MB`;
  if (num >= 1024) return `${Math.round(num / 1024)} KB`;
  return `${num} B`;
}

export function fmtTimeSec(sec?: number | null): string {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const STATUS_LABELS: Record<string, string> = {
  blocked: '前置未完成',
  queued: '等待执行',
  running: '执行中',
  attention: '待我处理',
  quota: '等待额度',
  completed: '已完成',
  partial: '部分完成',
  paused: '已暂停',
  accepted: '当前轮已接收',
  sending: '正在投递',
  delivered: '已发起下一轮',
  failed: '失败',
  declined: '未授权',
  cancelled: '已停止',
  withdrawn: '已撤回',
  engine_queue: '已在引擎排队',
  resent: '已重新发送',
  idle: '空闲',
  watching: '跟踪中',
  triggered: '已交棒',
};

export function statusLabel(s?: string | null): string {
  if (!s) return '';
  return STATUS_LABELS[s] || s;
}

const LEVEL_NAMES: Record<string, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  max: 'Max',
  ultra: 'Ultra',
  persistent: 'Persistent',
  minimal: 'Minimal',
  off: 'Off',
  none: 'None',
};

export function levelName(l?: string | null): string {
  if (!l) return '';
  return LEVEL_NAMES[l] || l;
}

export function effortLabel(m?: ModelOption | null, v?: string | null): string {
  if (!v) return '';
  return m?.levelNames?.[v] || levelName(v);
}

export function isTopEffort(m?: ModelOption | null, v?: string | null): boolean {
  if (!v) return false;
  if (['ultra', 'persistent', 'max'].includes(v)) return true;
  const lv = m?.levels || [];
  return lv.length >= 4 && lv[lv.length - 1] === v;
}

export function effectiveEffort(p?: Partial<Participant> | null, c?: Connection | null): string {
  const m = c?.models?.find((x) => x.id === p?.model);
  if (!m?.levels?.length) return '';
  if (p?.effort && m.levels.includes(p.effort)) return p.effort;
  return m.defaultLevel && m.levels.includes(m.defaultLevel) ? m.defaultLevel : m.levels[0];
}

export function modelName(p?: Partial<Participant> | null, c?: Connection | null): string {
  return c?.models?.find((m) => m.id === p?.model)?.name || p?.model || '未选模型';
}

export function modelFull(p?: Partial<Participant> | null, c?: Connection | null): string {
  const m = c?.models?.find((x) => x.id === p?.model);
  const e = effectiveEffort(p, c);
  return modelName(p, c) + (e ? ` · ${effortLabel(m, e)}` : '');
}

export async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const node = document.createElement('textarea');
    node.value = text;
    document.body.append(node);
    node.select();
    const copied = document.execCommand('copy');
    node.remove();
    if (!copied) throw new Error('无法访问剪贴板');
  }
}

export function colLetter(i: number): string {
  let n = i + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function isNumericCell(val: unknown): boolean {
  const s = String(val ?? '').trim();
  return s !== '' && /^[+-]?(?:\d{1,3}(?:,\d{3})*|\d+)(?:\.\d+)?%?$/.test(s);
}

export function parseCellRange(rangeText: string) {
  const m = String(rangeText || '').trim().toUpperCase().match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
  if (!m) return null;
  const toIdx = (col: string) => col.split('').reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
  const c1 = toIdx(m[1]);
  const r1 = Number(m[2]);
  const c2 = m[3] ? toIdx(m[3]) : c1;
  const r2 = m[4] ? Number(m[4]) : r1;
  return { cMin: Math.min(c1, c2), cMax: Math.max(c1, c2), rMin: Math.min(r1, r2), rMax: Math.max(r1, r2) };
}

export function getRectSnapshot(el?: Element | null) {
  if (!el) return { left: 20, top: 40, right: 40, bottom: 60, width: 20, height: 20 };
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
}
