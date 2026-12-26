import { useSyncExternalStore } from 'react';
import { capability, effectiveApproval, permissionPresets } from '../policy.mjs';
import {
  baseName,
  copyToClipboard,
  dedupPaths,
  effectiveEffort,
  getRectSnapshot,
  isUnassignedThread,
  parentDirOf,
  samePath,
  savedPref,
  savePref,
  shortTime,
  statusLabel,
  workspaceDirsOf,
} from './lib/helpers.ts';
import type {
  ChatMessage,
  Connection,
  DiffAnnotationDraft,
  DiffResult,
  DiscoverAgentItem,
  FollowupItem,
  KnownWorkspace,
  LocalToolsConfig,
  MaterialMeta,
  MessageSearchHit,
  ModalSpec,
  ModelOption,
  PanelKind,
  Participant,
  PendingAttentionItem,
  PlaybookItem,
  PopoverSpec,
  ProjectRuleFile,
  QuoteItem,
  RoomData,
  RunOverview,
  SavedProject,
  SharedContext,
  SideChatState,
  StreamEvent,
  StudioBridge,
  StudioConfig,
  TaskDetail,
  Thread,
  UsageDetailResponse,
  UsageLedgerSummary,
  UsageSlot,
  ViewerTab,
  WatchItem,
  WorkbenchAnnDraft,
  WorkbenchState,
} from './types.ts';

export interface StoreState {
  online: boolean;
  connectError: string;
  plugin: boolean;
  small: boolean;
  navOpen: boolean;
  navWidth: number;
  rightWidth: number;
  panel: PanelKind;
  lastPanel: PanelKind;
  taskId: string;
  wbWide: boolean;

  config: StudioConfig;
  hostTheme: string;
  accent: 'blue' | 'indigo' | 'emerald' | 'amber';
  threads: Thread[];
  room: RoomData | null;
  connections: Connection[];
  workspaces: KnownWorkspace[];
  projects: SavedProject[];
  watches: WatchItem[];
  pending: PendingAttentionItem[];
  usage: UsageSlot[];
  usageDetail: UsageDetailResponse | null;
  usageLoading: boolean;
  usageTab: 'quotas' | 'ledger';
  ledgerRange: 'today' | 'week' | 'month' | 'all';
  ledger: UsageLedgerSummary | null;
  localTools: LocalToolsConfig | null;
  playbooks: PlaybookItem[];
  storageInfo: Array<{ key: string; folder: string; bytes: number }> | null;
  skills: Array<{ id: string; name: string; description: string; source: string }>;

  attentionIds: Set<string>;
  closedGroups: Set<string>;
  dismissedDock: Set<string>;
  inlineApprovalIdx: number;

  // 输入与主聊状态
  composerText: string;
  memo: boolean;
  files: MaterialMeta[];
  quotes: QuoteItem[];
  requesting: boolean;
  editingMsgId: string;
  expanded: boolean;
  pinnedScroll: boolean;
  locatedMsgId: string;
  roomResetSeq: number;

  // 活动 / 详情 / 筛选
  runFilter: string;
  personFilter: string;
  statusFilter: string;
  detail: TaskDetail | null;
  extraMaterials: MaterialMeta[];
  taskFiles: MaterialMeta[];

  // Diff 与审阅批注
  diff: DiffResult | null;
  diffPending: boolean;
  diffFilesCollapsed: boolean;
  annDraft: DiffAnnotationDraft | null;
  reviewTarget: string;
  activeWorktree: string;
  activeRoot: string;

  // 产物工作台
  workbench: WorkbenchState | null;
  wbAnnDraft: WorkbenchAnnDraft;
  wbMdRender: boolean;
  wbHideMarks: boolean;
  wbFocusAnn: string;
  wbSheetIdx: number;

  // 文件多标签查看器
  viewerTabs: ViewerTab[];
  viewerTabId: string;

  // 共享状态卡与规则
  ctxEditKey: string;
  projectRules: ProjectRuleFile[] | null;

  // 侧边追问
  sideChat: SideChatState | null;
  sideAsking: boolean;

  // 浮层、弹窗、Toast 与设置刷新态
  popover: PopoverSpec | null;
  modal: ModalSpec | null;
  extraModal: ModalSpec | null;
  refreshingConnId: string;
  discoverItems: DiscoverAgentItem[];
  discoverLoading: boolean;
  discoverError: string;
  discoverWithRegistry: boolean;
  toastText: string;
  toastVisible: boolean;
  timerTick: number;
}

const DEFAULT_WORKBENCH = (): WorkbenchState => ({
  loading: false,
  registered: [],
  workspace: [],
  manifest: { items: [], note: '' },
  filter: 'all',
  subtab: 'files',
  preview: null,
  syncMsg: null,
  target: '',
});

export class StudioStore {
  bridge: StudioBridge;
  state: StoreState;

  private listeners = new Set<() => void>();
  private darkMedia = matchMedia('(prefers-color-scheme: dark)');
  private toastTimer: number | null = null;
  private locatedTimer: number | null = null;
  private detailTimer: number | null = null;
  private usagePollTimer: number | null = null;
  private tickTimer: number | null = null;
  private draftSaves = new Map<string, { data: any; timer: number }>();
  private draftVersion = 0;
  private navigationSeq = 0;
  private loadWbVersion = 0;
  private previewWbVersion = 0;
  private diffVersion = 0;
  private detailVersion = 0;
  private viewerSeq = 0;
  private discoverSeq = 0;
  private playbooksLoaded = false;
  private delivery: { key: string; client_id: string } | null = null;
  private allowedExternalFiles = new Set<string>();
  private allowedExternalDirs = new Set<string>();
  private wbCsvAnchor = '';
  private returnFocusEl: HTMLElement | null = null;
  private attachTarget: { to: 'compose' | 'task' | 'extra'; room: string; task: string; request: string } | null = null;
  private contextOriginal: SharedContext = {};

  // 可选 DOM 引用回调，由 React 壳组件注入
  composerEl: HTMLTextAreaElement | null = null;
  feedEl: HTMLDivElement | null = null;
  pickerEl: HTMLInputElement | null = null;
  scrollToMessageHandler: ((msgId: string) => void) | null = null;
  scrollToBottomHandler: (() => void) | null = null;
  editQuoteHandler: ((quoteId: string, anchorEl?: HTMLElement | null) => void) | null = null;

  constructor(bridge: StudioBridge) {
    this.bridge = bridge;
    const small = bridge.plugin || window.innerWidth < 820;
    this.state = {
      online: true,
      connectError: '',
      plugin: !!bridge.plugin,
      small,
      navOpen: !bridge.plugin && window.innerWidth >= 980 && savedPref('nav', true),
      navWidth: savedPref('left', 226),
      rightWidth: savedPref('right', 364),
      panel: '',
      lastPanel: 'activity',
      taskId: '',
      wbWide: false,

      config: {},
      hostTheme: bridge.theme || '',
      accent: (['blue', 'indigo', 'emerald', 'amber'].includes(String(savedPref('accent', 'blue')))
        ? savedPref('accent', 'blue')
        : 'blue') as 'blue' | 'indigo' | 'emerald' | 'amber',
      threads: [],
      room: null,
      connections: [],
      workspaces: [],
      projects: [],
      watches: [],
      pending: [],
      usage: [],
      usageDetail: null,
      usageLoading: false,
      usageTab: 'quotas',
      ledgerRange: 'week',
      ledger: null,
      localTools: null,
      playbooks: [],
      storageInfo: null,
      skills: [],

      attentionIds: new Set(),
      closedGroups: new Set(),
      dismissedDock: new Set(),
      inlineApprovalIdx: 0,

      composerText: '',
      memo: false,
      files: [],
      quotes: [],
      requesting: false,
      editingMsgId: '',
      expanded: false,
      pinnedScroll: true,
      locatedMsgId: '',
      roomResetSeq: 0,

      runFilter: '',
      personFilter: '',
      statusFilter: '',
      detail: null,
      extraMaterials: [],
      taskFiles: [],

      diff: null,
      diffPending: false,
      diffFilesCollapsed: false,
      annDraft: null,
      reviewTarget: '',
      activeWorktree: '',
      activeRoot: '',

      workbench: null,
      wbAnnDraft: {},
      wbMdRender: true,
      wbHideMarks: false,
      wbFocusAnn: '',
      wbSheetIdx: 0,

      viewerTabs: [],
      viewerTabId: '',

      ctxEditKey: '',
      projectRules: null,

      sideChat: null,
      sideAsking: false,

      popover: null,
      modal: null,
      extraModal: null,
      refreshingConnId: '',
      discoverItems: [],
      discoverLoading: false,
      discoverError: '',
      discoverWithRegistry: false,
      toastText: '',
      toastVisible: false,
      timerTick: 0,
    };

    this.darkMedia.addEventListener('change', () => this.applyTheme());
    this.tickTimer = window.setInterval(() => {
      if (this.hasRunningTimers()) {
        this.setState({ timerTick: this.state.timerTick + 1 });
      }
    }, 1000);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): StoreState => this.state;

  setState(patch: Partial<StoreState> | ((prev: StoreState) => Partial<StoreState>)): void {
    const nextPatch = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = { ...this.state, ...nextPatch };
    for (const listener of this.listeners) listener();
  }

  // 便捷只读派生属性
  get id(): string { return this.state.room?.thread?.thread_id || ''; }
  get thread(): (Thread & { live_run?: any; codex_session_id?: string }) | null { return this.state.room?.thread || null; }
  get members(): Participant[] { return this.thread?.participants || []; }
  get messages(): ChatMessage[] { return this.state.room?.messages || []; }
  get runs(): RunOverview[] { return this.state.room?.runs || []; }
  get busy(): boolean { return !!this.state.room?.busy; }
  get lead(): Participant | undefined { return this.members.find((p) => p.id === this.thread?.lead_id); }
  get activeViewer(): ViewerTab | null {
    return this.state.viewerTabs.find((t) => t.id === this.state.viewerTabId) || null;
  }

  conn(p?: { connection_id?: string } | null): Connection | undefined {
    return this.state.connections.find((c) => c.id === p?.connection_id);
  }

  tasks() {
    return this.runs.flatMap((r) => r.tasks || []);
  }

  private hasRunningTimers(): boolean {
    if (this.state.detail && this.state.detail.started_at && !this.state.detail.ended_at) return true;
    return this.tasks().some((t) => ['running', 'attention'].includes(t.status) && !!t.started_at);
  }

  api = (action: string, payload: Record<string, any> = {}) => this.bridge.api(action, payload);

  notice = (text: string): void => {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.setState({ toastText: text, toastVisible: true });
    this.toastTimer = window.setTimeout(() => {
      this.setState({ toastVisible: false });
    }, 3800);
  };

  hideToast = (): void => {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.setState({ toastVisible: false });
  };

  fail = (err: unknown): void => {
    const msg = err instanceof Error ? err.message : String(err || '操作失败');
    this.notice(msg);
  };

  copy = async (text: string): Promise<void> => {
    await copyToClipboard(text);
    this.notice('已复制');
  };

  applyTheme = (): void => {
    const cfg = this.state.config;
    const set = cfg.theme === 'system'
      ? (this.state.hostTheme || (this.darkMedia.matches ? 'dark' : 'light'))
      : (cfg.theme || 'light');
    document.documentElement.dataset.theme = set;
    document.documentElement.dataset.accent = this.state.accent || 'blue';
    document.documentElement.classList.toggle('reduce', !!cfg.reduce_motion);
    try {
      (window as any).chrome?.webview?.postMessage({ action: 'theme', dark: set === 'dark' });
    } catch {}
  };

  setAccent = (accent: 'blue' | 'indigo' | 'emerald' | 'amber'): void => {
    savePref('accent', accent);
    this.setState({ accent });
    this.applyTheme();
  };

  handleResize = (): void => {
    const small = this.state.plugin || window.innerWidth < 820;
    const patch: Partial<StoreState> = { small };
    if (small) patch.navOpen = false;
    if (window.innerWidth < 1040 && this.state.panel && !this.state.plugin) patch.navOpen = false;
    this.setState(patch);
    this.closePopover();
  };

  toggleNav = (): void => {
    const next = !this.state.navOpen;
    const patch: Partial<StoreState> = { navOpen: next };
    if (next && window.innerWidth < 1140 && this.state.panel && !this.state.small) patch.panel = '';
    if (!this.state.small) savePref('nav', next);
    this.setState(patch);
  };

  setSidebarWidth = (side: 'left' | 'right', px: number): void => {
    const clamped = Math.max(180, Math.min(640, Math.round(px)));
    savePref(side, clamped);
    this.setState(side === 'left' ? { navWidth: clamped } : { rightWidth: clamped });
  };

  restoreWidths = (): void => {
    savePref('left', 226);
    savePref('right', 364);
    this.setState({ navWidth: 226, rightWidth: 364 });
  };

  toggleGroup = (key: string): void => {
    const next = new Set(this.state.closedGroups);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    this.setState({ closedGroups: next });
  };

  // ==================== 草稿管理 ====================
  private draftKey(tid = this.id): string {
    return 'draft.' + (tid || 'new');
  }

  saveDraft = (): void => {
    if (!this.state.config.save_drafts) return;
    this.draftVersion += 1;
    const { composerText, files, quotes, memo } = this.state;
    savePref(this.draftKey(), { text: composerText, files, quotes, memo });
    if (!this.state.plugin || !this.id) return;
    const data = { id: this.id, text: composerText, attachments: files.map((f) => f.id), memo };
    const existing = this.draftSaves.get(this.id);
    if (existing) clearTimeout(existing.timer);
    const timer = window.setTimeout(() => {
      this.draftSaves.delete(data.id);
      this.api('draft.save', data).catch(this.fail);
    }, data.text ? 180 : 0);
    this.draftSaves.set(this.id, { data, timer });
  };

  private clearSentDraft({ id, text, memo, attachments }: { id: string; text: string; memo: boolean; attachments: string[] }) {
    if (!this.state.config.save_drafts) return;
    const key = 'draft.' + id;
    const prior = savedPref<any>(key, null);
    if (
      prior?.text?.trim() === text &&
      !!prior.memo === !!memo &&
      JSON.stringify((prior.files || []).map((f: any) => f.id)) === JSON.stringify(attachments)
    ) {
      savePref(key, null);
    }
    if (!this.state.plugin) return;
    const pending = this.draftSaves.get(id);
    if (
      pending &&
      pending.data.text.trim() === text &&
      !!pending.data.memo === !!memo &&
      JSON.stringify(pending.data.attachments) === JSON.stringify(attachments)
    ) {
      clearTimeout(pending.timer);
      this.draftSaves.delete(id);
    }
    this.api('draft.save', { id, clearIf: { text, memo: !!memo, attachments }, text: '', attachments: [] }).catch(this.fail);
  }

  restoreDraft = (): void => {
    const draft = this.state.config.save_drafts ? savedPref<any>(this.draftKey(), {}) : {};
    this.setState({
      composerText: draft.text || '',
      files: Array.isArray(draft.files) ? draft.files : [],
      quotes: Array.isArray(draft.quotes) ? draft.quotes : [],
      memo: !!draft.memo,
    });
    if (this.state.plugin && this.id && this.state.config.save_drafts) {
      const id = this.id;
      const version = ++this.draftVersion;
      this.api('draft.get', { id }).then((data) => {
        if (this.id !== id || this.draftVersion !== version || data?.text === undefined) return;
        this.setState({
          composerText: data.text || '',
          files: Array.isArray(data.files) ? data.files : [],
          memo: !!data.memo,
        });
      }).catch(this.fail);
    }
  };

  setComposerText = (text: string): void => {
    this.setState({ composerText: text });
    this.saveDraft();
  };

  insertText = (text: string): void => {
    const input = this.composerEl;
    if (!input) {
      this.setComposerText(this.state.composerText + text);
      return;
    }
    input.focus();
    const start = input.selectionStart ?? this.state.composerText.length;
    const end = input.selectionEnd ?? start;
    const next = this.state.composerText.slice(0, start) + text + this.state.composerText.slice(end);
    this.setComposerText(next);
    requestAnimationFrame(() => {
      const pos = start + text.length;
      input.setSelectionRange(pos, pos);
      input.focus();
    });
  };

  toggleMemo = (): void => {
    this.setState({ memo: !this.state.memo });
    this.saveDraft();
    this.composerEl?.focus();
  };

  addQuote = ({ message_id = '', author = '', excerpt = '', comment = '' } = {}): QuoteItem | null => {
    const clean = String(excerpt || '').replace(/\r\n/g, '\n').trim();
    if (!clean) return null;
    const q: QuoteItem = {
      id: 'q-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      message_id,
      author,
      excerpt: clean.slice(0, 1400),
      comment: String(comment || '').trim().slice(0, 600),
    };
    this.setState({ quotes: [...this.state.quotes.slice(-5), q] });
    this.saveDraft();
    return q;
  };

  updateQuoteComment = (quoteId: string, comment: string): void => {
    this.setState({
      quotes: this.state.quotes.map((q) => (q.id === quoteId ? { ...q, comment: comment.trim().slice(0, 600) } : q)),
    });
    this.saveDraft();
  };

  removeQuote = (quoteId: string): void => {
    this.setState({ quotes: this.state.quotes.filter((q) => q.id !== quoteId) });
    this.saveDraft();
  };

  // ==================== 启动、重载与 SSE 流 ====================
  async init(): Promise<void> {
    try {
      const cursor = await this.reload(this.bridge.session || savedPref('room', ''));
      if (this.bridge.settings) this.openSettings(this.bridge.settings);
      this.bridge.watch(
        cursor,
        (evt) => {
          try { this.handleStreamEvent(evt); } catch (err) { console.error(err); }
        },
        (online) => {
          if (online !== this.state.online) this.setState({ online });
        },
      );
      if (!this.state.plugin && !this.state.modal) {
        requestAnimationFrame(() => this.composerEl?.focus());
      }
    } catch (e: any) {
      const msg = e?.message || String(e);
      this.setState({ connectError: msg });
      this.notice(msg);
    }
  }

  navigate = async (data: { theme?: string; session?: string; settings?: string }): Promise<void> => {
    if (data?.theme) {
      this.setState({ hostTheme: data.theme });
      this.applyTheme();
    }
    if (data?.session && data.session !== this.id) {
      await this.openRoom(data.session).catch(this.fail);
    }
    if (data?.settings) this.openSettings(data.settings);
  };

  reload = async (targetId = this.id): Promise<string | number> => {
    const turn = this.navigationSeq;
    const data = await this.api('bootstrap', { id: targetId });
    if (turn !== this.navigationSeq) return data.cursor;
    const patch: Partial<StoreState> = {
      connectError: '',
      threads: data.threads || [],
      connections: data.connections || [],
      config: data.config || {},
      workspaces: data.workspaces || [],
      projects: data.projects || [],
      watches: data.watches || [],
      pending: Array.isArray(data.pending) ? data.pending : this.state.pending,
    };
    if (data.usage?.length) patch.usage = data.usage;
    if (data.usageDetail) patch.usageDetail = data.usageDetail;
    if (data.ledger) patch.ledger = data.ledger;
    if (data.localTools) patch.localTools = data.localTools;
    if (Array.isArray(data.playbooks)) patch.playbooks = data.playbooks;
    this.setState(patch);
    this.applyTheme();
    if (!this.id || data.room?.thread?.thread_id !== this.id) {
      this.showRoom(data.room || null);
    } else {
      this.setState({ room: data.room });
    }
    return data.cursor;
  };

  showRoom = (room: RoomData | null): void => {
    this.navigationSeq += 1;
    let nextPanel: PanelKind = this.state.panel === 'viewer' ? (this.state.lastPanel || '') : this.state.panel;
    let nextNav = this.state.navOpen;
    if (this.state.small) {
      nextPanel = '';
      nextNav = false;
    }
    if (room?.busy && this.state.config.show_activity && window.innerWidth >= 1080 && !this.state.plugin && !savedPref('hidePanel', false)) {
      nextPanel = 'activity';
    }
    const nextId = room?.thread?.thread_id || '';
    if (nextId) savePref('room', nextId);
    this.contextOriginal = room?.context ? { ...room.context } : {};

    this.setState({
      room,
      panel: nextPanel,
      navOpen: nextNav,
      editingMsgId: '',
      runFilter: '',
      personFilter: '',
      statusFilter: '',
      taskId: '',
      expanded: false,
      detail: null,
      extraMaterials: [],
      taskFiles: [],
      diff: null,
      diffPending: false,
      diffFilesCollapsed: false,
      annDraft: null,
      reviewTarget: '',
      activeWorktree: '',
      activeRoot: '',
      workbench: null,
      wbAnnDraft: {},
      wbWide: false,
      wbSheetIdx: 0,
      wbFocusAnn: '',
      projectRules: null,
      ctxEditKey: '',
      viewerTabs: [],
      viewerTabId: '',
      sideChat: null,
      sideAsking: false,
      inlineApprovalIdx: 0,
      pinnedScroll: true,
      roomResetSeq: this.state.roomResetSeq + 1,
    });
    this.restoreDraft();
    if (nextId && nextPanel === 'files') this.loadWorkbench().catch(this.fail);
    if (nextId && nextPanel === 'diff') this.loadDiff().catch(this.fail);
    if (nextId && nextPanel === 'context') this.loadRules().catch(() => {});
    if (nextId && nextPanel === 'side') this.loadSideChat().catch(() => {});
  };

  refreshThreads = (thread: Thread): void => {
    const list = [...this.state.threads];
    const idx = list.findIndex((t) => t.thread_id === thread.thread_id);
    if (idx < 0) list.unshift(thread);
    else list[idx] = thread;
    list.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
    const nextRoom = this.state.room && thread.thread_id === this.id
      ? { ...this.state.room, thread }
      : this.state.room;
    this.setState({ threads: list, room: nextRoom });
  };

  openRoom = async (id: string): Promise<boolean> => {
    const turn = ++this.navigationSeq;
    this.saveDraft();
    this.closeAll();
    const next = await this.api('room', { id });
    if (turn !== this.navigationSeq) return false;
    this.showRoom(next);
    requestAnimationFrame(() => this.composerEl?.focus());
    return true;
  };

  createRoom = async (
    workspace = '',
    opts: { unassigned?: boolean; workspaces?: string[]; project_id?: string; project_name?: string; project_files?: string[] } = {},
  ): Promise<boolean> => {
    const turn = ++this.navigationSeq;
    const payload = opts.unassigned
      ? { unassigned: true }
      : {
          workspace: workspace || opts.workspaces?.[0] || this.state.config.default_workspace,
          ...(Array.isArray(opts.workspaces) && opts.workspaces.length ? { workspaces: opts.workspaces } : {}),
          ...(opts.project_id ? { project_id: opts.project_id } : {}),
          ...(opts.project_name ? { project_name: opts.project_name } : {}),
          ...(Array.isArray(opts.project_files) && opts.project_files.length ? { project_files: opts.project_files } : {}),
        };
    const t = await this.api('create', payload);
    this.refreshThreads(t);
    if (turn !== this.navigationSeq) return false;
    return this.openRoom(t.thread_id);
  };

  ensureRoom = async (): Promise<void> => {
    if (this.id) return;
    const { composerText, files, memo, quotes } = this.state;
    const ok = await this.createRoom();
    if (!ok) throw new Error('会话已切换，未发送');
    this.setState({ composerText, files, memo, quotes });
  };

  patchThread = async (id: string, fields: Record<string, any>): Promise<void> => {
    const r = await this.api('patch', { id, ...fields });
    this.refreshThreads(r);
    if (r.archived && this.id === id) {
      this.saveDraft();
      this.showRoom(null);
      await this.reload('');
    }
    if (fields.archived === false) await this.openRoom(id);
  };

  applyWorkspace = async (workspace: string, unassigned = false, extra: Record<string, any> = {}): Promise<void> => {
    this.closeAll();
    const blank = !!this.id && !this.messages.length && !this.runs.length && !this.busy;
    if (blank) {
      await this.patchThread(this.id, unassigned ? { unassigned: true } : { workspace, unassigned: false, ...extra });
      this.notice(unassigned ? '已设为无项目归属（默认工作区）' : `已切换项目 · ${extra.project_name || baseName(workspace)}`);
      return;
    }
    await this.createRoom(unassigned ? '' : workspace, { unassigned, ...extra });
  };

  private handleStreamEvent(evt: StreamEvent): void {
    const { type, id = '', data: d = {} } = evt;
    if (type === 'reset') { this.reload().catch(this.fail); return; }
    if (type === 'connections') { this.setState({ connections: d.connections || [] }); return; }
    if (type === 'config') { this.setState({ config: d.config || {} }); this.applyTheme(); return; }
    if (type === 'watches') { this.setState({ watches: d.watches || [] }); return; }
    if (type === 'projects') { this.setState({ projects: d.projects || [] }); return; }
    if (type === 'tools') { this.setState({ localTools: d.localTools || null }); return; }
    if (type === 'playbooks') { this.setState({ playbooks: d.playbooks || [] }); return; }
    if (type === 'thread' && d.thread) { this.refreshThreads(d.thread); return; }
    if (type === 'external') {
      if (id !== this.id && !this.state.threads.some((t) => t.thread_id === id)) {
        this.reload().catch(this.fail);
      } else if (id === this.id && !this.busy) {
        this.api('room', { id }).then((r: RoomData) => {
          if (this.id !== id || this.busy) return;
          if (
            d?.edited ||
            d?.recalled ||
            r.messages.length !== this.messages.length ||
            r.messages.at(-1)?.id !== this.messages.at(-1)?.id
          ) {
            this.setState({ room: r });
          }
          this.refreshThreads(r.thread);
        }).catch(() => {});
      }
      return;
    }
    if (type === 'run' && d.run) {
      const attn = new Set(this.state.attentionIds);
      if (d.run.status === 'attention') attn.add(id);
      else attn.delete(id);
      this.setState({ attentionIds: attn });
      this.api('pending.list').then((list) => this.setState({ pending: list || [] })).catch(() => {});
      if (id !== this.id) return;
    }
    if (id !== this.id || !this.state.room) return;
    if (type === 'review') {
      this.setState({ room: { ...this.state.room, annotations: d.annotations || [] } });
      return;
    }
    if (type === 'artifacts') {
      const wb = this.state.workbench;
      if (wb) {
        const reg = d.artifacts || [];
        const ws = (wb.workspace || []).filter((f) => !reg.some((a: any) => a.relative === f.relative && a.root === f.root));
        this.setState({ workbench: { ...wb, registered: reg, workspace: ws } });
      }
      return;
    }
    if (type === 'manifest') {
      const wb = this.state.workbench;
      if (wb && !wb.saving) {
        this.setState({ workbench: { ...wb, manifest: d.manifest || { items: [], note: '' } } });
      }
      return;
    }
    if (type === 'message' && d.message) {
      if (!this.messages.some((m) => m.id === d.message.id)) {
        this.setState({ room: { ...this.state.room, messages: [...this.messages, d.message] } });
      }
      return;
    }
    if (type === 'run' && d.run) {
      const runs = [...this.runs];
      const idx = runs.findIndex((r) => r.id === d.run.id);
      if (idx < 0) runs.unshift(d.run);
      else runs[idx] = d.run;
      const busy = runs.some((r) => ['running', 'attention'].includes(r.status));
      this.setState({ room: { ...this.state.room, runs, busy } });
      const expand = () => {
        if (
          id === this.id &&
          this.busy &&
          this.state.config.show_activity &&
          !this.state.plugin &&
          window.innerWidth >= 1080 &&
          !savedPref('hidePanel', false) &&
          !this.state.panel
        ) {
          this.showPanel('activity');
        }
      };
      if (d.run.status === 'attention' || (d.run.tasks?.length || 0) > 1) expand();
      else if (idx < 0) {
        setTimeout(() => {
          if (this.runs.some((r) => r.id === d.run.id && r.status === 'running')) expand();
        }, 1300);
      }
      if (this.state.taskId) this.loadTaskDetail(false);
      return;
    }
    if (type === 'follow' && d.item) {
      const list = [...(this.state.room.followups || [])];
      const idx = list.findIndex((v) => v.id === d.item.id);
      if (idx < 0) list.push(d.item);
      else list[idx] = d.item;
      this.setState({ room: { ...this.state.room, followups: list } });
      if (this.state.taskId) this.loadTaskDetail(false);
      return;
    }
    if (type === 'context' && d.context) {
      this.contextOriginal = { ...d.context };
      this.setState({ room: { ...this.state.room, context: d.context } });
    }
  }

  // ==================== 跨会话 FTS5 全文搜索与定位 ====================
  searchMessages = async (query: string, { limit = 30, includeArchived = false } = {}): Promise<MessageSearchHit[]> => {
    const q = String(query || '').trim();
    if (!q) return [];
    const res = await this.api('search.messages', { query: q, limit, include_archived: includeArchived });
    return Array.isArray(res?.results) ? res.results : [];
  };

  jumpToMessage = async (threadId: string, messageId: string): Promise<void> => {
    this.closeAll();
    if (threadId && threadId !== this.id) {
      const ok = await this.openRoom(threadId);
      if (!ok) return;
    }
    // 若命中消息不在当前已加载的 300 条内，自动拉取全部历史消息再精确定位
    if (messageId && !this.messages.some((m) => m.id === messageId) && !this.state.expanded) {
      await this.loadOlderMessages();
    }
    this.highlightMessage(messageId);
  };

  highlightMessage = (messageId: string): void => {
    if (!messageId) return;
    this.setState({ locatedMsgId: messageId, pinnedScroll: false });
    requestAnimationFrame(() => {
      this.scrollToMessageHandler?.(messageId);
    });
    if (this.locatedTimer) clearTimeout(this.locatedTimer);
    this.locatedTimer = window.setTimeout(() => {
      if (this.state.locatedMsgId === messageId) this.setState({ locatedMsgId: '' });
    }, 1600);
  };

  // ==================== 发送、撤回、编辑、分支与书签 ====================
  sendMessage = async (fromTask = false, taskInputText = '', taskSync = false): Promise<boolean> => {
    if (this.state.requesting) return false;
    const text = (fromTask ? taskInputText : this.state.composerText).trim();
    if (!text) return false;
    const task_id = fromTask ? this.state.taskId : undefined;
    if (fromTask && this.state.detail?.phase === 'watch') {
      const watcher = this.state.watches.find(
        (w) => w.thread_id === this.id && w.codex_session_id === this.state.detail?.session_id,
      );
      if (!watcher) throw new Error('请重新选择跟踪的会话');
      await this.api('watch.send', { id: this.id, watch_id: watcher.watch_id, text });
      this.notice('已加入原会话队列');
      return true;
    }
    const memo = !fromTask && this.state.memo;
    if (memo && this.state.files.length) throw new Error('备忘只保留文字，请移除附件或切回群聊');
    const list = [...(fromTask ? this.state.taskFiles : this.state.files)];
    const origin = this.id;
    const quotes = !fromTask && !memo ? [...this.state.quotes] : [];

    this.setState({ requesting: true, popover: null });
    try {
      await this.ensureRoom();
      const id = this.id;
      if ((origin && origin !== id) || (fromTask && task_id !== this.state.taskId)) {
        throw new Error('发送位置已变化，请核对后重发');
      }
      const payload = {
        id,
        text,
        task_id,
        memo,
        sync: fromTask ? taskSync : false,
        attachments: list.map((a) => a.id),
        ...(quotes.length ? { quotes } : {}),
      };
      const key = JSON.stringify(payload);
      if (this.delivery?.key !== key) {
        this.delivery = {
          key,
          client_id: 'msg-' + Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
        };
      }
      const reply = await this.api('send', { ...payload, client_id: this.delivery.client_id });
      this.delivery = null;
      if (reply.status === 'failed') {
        this.notice('投递失败 · ' + (reply.error || '请检查活动'));
      } else if (['accepted', 'queued', 'engine_queue', 'sending'].includes(reply.status)) {
        this.notice(
          reply.status === 'queued'
            ? (reply.forReview ? '已排入主 Agent 核验，可编辑或撤回' : '已排入下一轮')
            : statusLabel(reply.status),
        );
      }

      if (id !== this.id || (fromTask && task_id !== this.state.taskId)) {
        if (!fromTask) this.clearSentDraft(payload);
        else if (savedPref('task.' + task_id, '').trim() === text) savePref('task.' + task_id, null);
        return true;
      }

      const remaining = (arr: MaterialMeta[]) => arr.filter((f) => !payload.attachments.includes(f.id));
      if (fromTask) {
        savePref('task.' + task_id, null);
        this.setState({ taskFiles: remaining(this.state.taskFiles) });
        this.loadTaskDetail(false);
      } else {
        const sentQIds = new Set(quotes.map((q) => q.id));
        const sameText = this.state.composerText.trim() === text;
        this.setState({
          composerText: sameText ? '' : this.state.composerText,
          files: remaining(this.state.files),
          quotes: this.state.quotes.filter((q) => !sentQIds.has(q.id)),
          memo: sameText && memo === this.state.memo ? false : this.state.memo,
        });
        this.saveDraft();
        this.scrollToBottomHandler?.();
      }
      if (this.state.plugin) {
        const fresh = await this.api('room', { id });
        if (this.id === id) this.setState({ room: fresh });
      }
      if (!fromTask) requestAnimationFrame(() => this.composerEl?.focus());
      return true;
    } finally {
      this.setState({ requesting: false });
    }
  };

  recallMessage = async (msgId: string): Promise<void> => {
    if (!this.id || this.state.requesting) return;
    this.setState({ requesting: true });
    try {
      const id = this.id;
      const res = await this.api('recall', { id, message_id: msgId });
      const fresh = await this.api('room', { id });
      if (this.id !== id) return;
      const patch: Partial<StoreState> = { editingMsgId: '', room: fresh };
      if (res?.recalled) {
        patch.composerText = res.recalled.text || '';
        if (Array.isArray(res.recalled.attachments) && res.recalled.attachments.length) {
          const exists = new Set(this.state.files.map((f) => f.id));
          patch.files = [
            ...res.recalled.attachments.filter((a: any) => a?.id && !exists.has(a.id)),
            ...this.state.files,
          ];
        }
        if (Array.isArray(res.recalled.quotes) && res.recalled.quotes.length) {
          patch.quotes = res.recalled.quotes;
        }
        patch.memo = false;
      }
      this.setState(patch);
      this.refreshThreads(fresh.thread);
      this.saveDraft();
      requestAnimationFrame(() => {
        if (this.composerEl) {
          this.composerEl.focus();
          const len = this.composerEl.value.length;
          this.composerEl.setSelectionRange(len, len);
        }
      });
      this.notice('已停止当前任务并撤回消息，可重新编辑发送');
    } finally {
      this.setState({ requesting: false });
    }
  };

  startEditMessage = (msgId: string): void => {
    const m = this.messages.find((x) => x.id === msgId && x.sender === 'user');
    if (!m) return;
    const activeRun = this.runs.find((r) => ['running', 'attention'].includes(r.status));
    if (m.kind !== 'memo' && m.kind !== 'supplement' && activeRun && m.run_id === activeRun.id) {
      this.recallMessage(msgId).catch(this.fail);
      return;
    }
    this.setState({ editingMsgId: m.id });
  };

  cancelEditMessage = (): void => {
    if (this.state.editingMsgId) this.setState({ editingMsgId: '' });
  };

  saveEditMessage = async (msgId: string, nextText: string): Promise<void> => {
    const m = this.messages.find((x) => x.id === msgId && x.sender === 'user');
    if (!m) return;
    const text = String(nextText || '').trim();
    if (!text) { this.notice('消息内容不能为空'); return; }
    if (m.kind === 'memo') {
      const updated = await this.api('message.edit', { id: this.id, message_id: m.id, text });
      if (this.state.room) {
        const nextMsgs = this.messages.map((x) => (x.id === m.id ? updated : x));
        this.setState({ room: { ...this.state.room, messages: nextMsgs }, editingMsgId: '' });
      }
      this.notice('已保存备忘修改');
      return;
    }
    if (this.busy) {
      this.notice('当前会话正在执行任务，请先停止或撤回正在进行的任务后再编辑历史消息');
      return;
    }
    if (this.state.requesting) return;
    this.setState({ requesting: true });
    try {
      const origAttIds = (m.attachments || []).map((a: any) => (typeof a === 'object' ? a.id : a)).filter(Boolean);
      const origQuotes = Array.isArray(m.quotes) ? m.quotes : [];
      const forked = await this.api('fork', { id: this.id, message_id: m.id, exclude_message: true, extra_attachments: origAttIds });
      this.setState({ editingMsgId: '' });
      this.refreshThreads(forked);
      const opened = await this.openRoom(forked.thread_id);
      if (!opened) return;
      await this.api('send', {
        id: forked.thread_id,
        text,
        attachments: origAttIds,
        ...(origQuotes.length ? { quotes: origQuotes } : {}),
      });
      const fresh = await this.api('room', { id: forked.thread_id });
      if (this.id === forked.thread_id) {
        this.setState({ room: fresh });
        this.scrollToBottomHandler?.();
      }
      this.notice('已从新分支重新发送修改后的消息');
    } finally {
      this.setState({ requesting: false });
    }
  };

  forkFromMessage = async (msgId: string): Promise<void> => {
    if (!this.id) return;
    const forked = await this.api('fork', { id: this.id, message_id: msgId });
    this.refreshThreads(forked);
    await this.openRoom(forked.thread_id);
    this.notice('已从该消息分支出新会话');
  };

  toggleBookmark = async (msgId: string): Promise<void> => {
    const thread = this.id;
    const add = !(this.thread?.bookmarks || []).includes(msgId);
    const result = await this.api('bookmark', { id: thread, message: msgId, value: add });
    if (thread !== this.id) return;
    this.refreshThreads(result);
    this.notice(add ? '已添加书签' : '已取消书签');
  };

  loadOlderMessages = async (): Promise<void> => {
    const id = this.id;
    if (!id) return;
    const history: ChatMessage[] = await this.api('messages', { id, limit: 10000 });
    if (id !== this.id || !this.state.room) return;
    const ids = new Set(history.map((m) => m.id));
    this.setState({
      room: { ...this.state.room, messages: history.concat(this.messages.filter((m) => !ids.has(m.id))) },
      expanded: true,
    });
  };

  // ==================== 文件附件 ====================
  private makeAttachDest(to: 'compose' | 'task' | 'extra') {
    return {
      to,
      room: this.id,
      task: to === 'compose' ? '' : this.state.taskId,
      request: to === 'extra' ? (this.state.detail?.request?.id || '') : '',
    };
  }

  private checkAttachDest(p: { to: string; room: string; task: string; request: string }) {
    const ok =
      (!p.room || p.room === this.id) &&
      (p.to === 'compose' || (!!p.task && p.task === this.state.taskId)) &&
      (p.to !== 'extra' || (!!p.request && p.request === this.state.detail?.request?.id));
    if (!ok) throw new Error('添加位置已切换，未附加文件，请在原位置重新选择');
  }

  openFilePicker = (to: 'compose' | 'task' | 'extra'): void => {
    this.attachTarget = this.makeAttachDest(to);
    if (this.pickerEl) {
      this.pickerEl.value = '';
      this.pickerEl.click();
    }
  };

  addMaterial = async (
    material: any,
    relative?: string,
    to: 'compose' | 'task' | 'extra' = 'compose',
    where = this.makeAttachDest(to),
  ): Promise<void> => {
    this.checkAttachDest(where);
    await this.ensureRoom();
    const id = this.id;
    if (!where.room) where.room = id;
    this.checkAttachDest(where);
    const meta: MaterialMeta = await this.api('attach', { id, relative, material });
    this.checkAttachDest(where);
    if (to === 'task') {
      if (!this.state.taskFiles.some((v) => v.hash === meta.hash && v.name === meta.name)) {
        this.setState({ taskFiles: [...this.state.taskFiles, meta] });
      }
    } else if (to === 'extra') {
      if (!this.state.extraMaterials.some((v) => v.hash === meta.hash && v.name === meta.name)) {
        this.setState({ extraMaterials: [...this.state.extraMaterials, meta] });
      }
    } else {
      if (!this.state.files.some((v) => v.hash === meta.hash && v.name === meta.name)) {
        this.setState({ files: [...this.state.files, meta] });
        this.saveDraft();
      }
    }
  };

  acceptFiles = async (
    fileList: File[],
    to: 'compose' | 'task' | 'extra' = this.attachTarget?.to || 'compose',
    where = this.attachTarget || this.makeAttachDest(to),
  ): Promise<void> => {
    this.checkAttachDest(where);
    if (!where.room) {
      await this.ensureRoom();
      where.room = this.id;
    }
    for (const file of fileList) {
      if (file.size > 8 * 1024 * 1024) throw new Error('每个附件最大 8 MB');
      const binary = /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/.test(file.type);
      const item: any = { name: file.name, kind: binary ? (file.type === 'application/pdf' ? 'pdf' : 'image') : 'text' };
      if (binary) {
        const data = await new Promise<string>((ok, fail) => {
          const reader = new FileReader();
          reader.onload = () => ok(String(reader.result || ''));
          reader.onerror = () => fail(reader.error);
          reader.readAsDataURL(file);
        });
        item.data = data.split(',')[1];
        item.mime = file.type;
      } else {
        if (file.size > 1048576) throw new Error('文本文件最大 1 MB');
        item.text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      }
      await this.addMaterial(item, undefined, to, where);
    }
  };

  detachFile = (id: string): void => {
    this.setState({ files: this.state.files.filter((a) => a.id !== id) });
    this.saveDraft();
  };

  detachTaskFile = (id: string): void => {
    this.setState({ taskFiles: this.state.taskFiles.filter((a) => a.id !== id) });
  };

  // ==================== 本地选择与项目编辑器 ====================
  pickLocalFolders = async ({ multi = true, title = '选择项目文件夹' } = {}): Promise<string[]> => {
    if (this.bridge.hostPickFolders) {
      const res = await this.bridge.hostPickFolders({ multi, title });
      if (Array.isArray(res)) return res.filter(Boolean);
    }
    const v = await this.api('pick', { multi, title });
    if (Array.isArray(v?.paths) && v.paths.length) return v.paths.filter(Boolean);
    return v?.path ? [v.path] : [];
  };

  pickLocalFiles = async ({ multi = true, title = '选择本地文件' } = {}): Promise<string[]> => {
    if (this.bridge.hostPickFiles) {
      const res = await this.bridge.hostPickFiles({ multi, title });
      if (Array.isArray(res)) return res.filter(Boolean);
    }
    const v = await this.api('pick.files', { multi, title });
    return Array.isArray(v?.paths) ? v.paths.filter(Boolean) : [];
  };

  openProjectEditor = (opts: {
    id?: string;
    mode?: 'create' | 'edit-saved' | 'edit-thread';
    name?: string;
    folders?: string[];
    files?: string[];
  } = {}): void => {
    this.openModal({
      kind: 'project-editor',
      draft: {
        id: opts.id || '',
        mode: opts.mode || 'create',
        name: opts.name || '',
        folders: dedupPaths(opts.folders || []),
        files: dedupPaths(opts.files || []),
        showManual: false,
      },
    });
  };

  submitProjectEditor = async (draft: {
    id: string;
    mode: 'create' | 'edit-saved' | 'edit-thread';
    name: string;
    folders: string[];
    files: string[];
  }): Promise<void> => {
    if (!draft.folders.length && !draft.files.length) {
      this.notice('请至少添加一个本地文件夹或本地文件');
      return;
    }
    const saved = await this.api('project.save', {
      project_id: draft.id,
      name: draft.name.trim(),
      folders: draft.folders,
      files: draft.files,
    });
    const projects = await this.api('projects').catch(() => this.state.projects);
    this.setState({ projects });
    this.closeAll();
    if (draft.mode === 'edit-thread' && this.id) {
      await this.patchThread(this.id, {
        workspace: saved.folders[0],
        workspaces: saved.folders,
        project_id: saved.id,
        project_name: saved.name,
        project_files: saved.files,
        unassigned: false,
      });
      this.setState({ activeRoot: '' });
      this.notice('已更新当前项目文件夹');
      if (this.state.panel === 'diff') this.loadDiff().catch(() => {});
      if (this.state.panel === 'context') this.loadRules().catch(() => {});
      return;
    }
    if (draft.mode === 'edit-saved') {
      this.notice(`已更新项目「${saved.name}」`);
      return;
    }
    await this.createRoom(saved.folders[0], {
      workspaces: saved.folders,
      project_id: saved.id,
      project_name: saved.name,
      project_files: saved.files,
    });
    this.notice(`已创建项目「${saved.name}」`);
  };

  removeSavedProject = async (pid: string): Promise<void> => {
    const res = await this.api('project.remove', { project_id: pid });
    this.setState({ projects: res.projects || [] });
    this.notice('已从项目列表移除');
  };

  // ==================== 浮层 Popover 与弹窗 Modal ====================
  closePopover = (): void => {
    if (this.state.popover) this.setState({ popover: null });
  };

  openMenuPopover = (
    name: string,
    anchorEl: Element | null | undefined,
    data: any = {},
    { triggerKey = '', cls = '' } = {},
  ): void => {
    const key = triggerKey || `${name}:`;
    if (this.state.popover && this.state.popover.triggerKey === key) {
      this.closePopover();
      return;
    }
    this.setState({
      popover: {
        kind: 'menu',
        name,
        triggerKey: key,
        anchorRect: getRectSnapshot(anchorEl),
        cls,
        data,
      },
    });
  };

  openModelPopover = async (
    anchorEl: Element | null | undefined,
    p?: Partial<Participant> | null,
    c?: Connection | null,
    isDefault = false,
    triggerKey = '',
  ): Promise<void> => {
    if (triggerKey && this.state.popover?.triggerKey === triggerKey) {
      this.closePopover();
      return;
    }
    let person = p;
    let conn = c;
    if (!isDefault && !this.id) {
      await this.ensureRoom();
      person = this.lead;
      conn = this.conn(this.lead);
    }
    if (!conn || conn.disabled) {
      this.notice('请先恢复该连接');
      return;
    }
    const list = conn.models || [];
    const curModel = list.find((m) => m.id === person?.model) || list[0] || null;
    this.setState({
      popover: {
        kind: 'model',
        triggerKey: triggerKey || `model:${person?.id || conn.id}`,
        anchorRect: getRectSnapshot(anchorEl),
        participant: { ...(person || {}) },
        connection: conn,
        isDefault,
        mode: curModel?.levels?.length ? 'effort' : 'list',
        model: curModel,
      },
    });
  };

  switchModelPopoverMode = (mode: 'effort' | 'list'): void => {
    const pop = this.state.popover;
    if (!pop || pop.kind !== 'model') return;
    this.setState({ popover: { ...pop, mode } });
  };

  selectModelItem = async (model: ModelOption): Promise<void> => {
    const pop = this.state.popover;
    if (!pop || pop.kind !== 'model') return;
    if (!model.levels?.length) {
      this.setState({ popover: { ...pop, model } });
      await this.applyEffortLevel('', false);
      return;
    }
    const nextEff = pop.participant?.model === model.id
      ? effectiveEffort(pop.participant, pop.connection)
      : (model.defaultLevel && model.levels.includes(model.defaultLevel) ? model.defaultLevel : model.levels[0]);
    this.setState({
      popover: {
        ...pop,
        model,
        mode: 'effort',
        participant: { ...pop.participant, model: model.id, effort: nextEff },
      },
    });
    await this.applyEffortLevel(nextEff, true);
  };

  applyEffortLevel = async (effort: string, keepOpen = true): Promise<void> => {
    const pop = this.state.popover;
    if (!pop || pop.kind !== 'model' || !pop.model) return;
    const { participant, connection, isDefault, model } = pop;
    if (keepOpen) {
      this.setState({
        popover: { ...pop, participant: { ...participant, model: model.id, effort } },
      });
    } else {
      this.closePopover();
    }
    if (isDefault) {
      await this.api('connection.save', { connection: { id: connection.id, defaultModel: model.id, defaultEffort: effort } });
      await this.reload();
    } else if (participant.id) {
      await this.changeMember({ action: 'update', member_id: participant.id, model: model.id, effort });
    }
  };

  openPermissionPopover = (anchorEl: Element | null | undefined): void => {
    const key = 'permission:';
    if (this.state.popover?.triggerKey === key) {
      this.closePopover();
      return;
    }
    this.setState({
      popover: {
        kind: 'permission',
        triggerKey: key,
        anchorRect: getRectSnapshot(anchorEl),
      },
    });
  };

  openModal = (spec: ModalSpec, { keepMenu = false } = {}): void => {
    if (!this.state.modal) {
      this.returnFocusEl = document.activeElement as HTMLElement | null;
    }
    if (!keepMenu) this.closePopover();
    this.hideToast();
    if (spec.kind !== 'usage' && !(spec.kind === 'prefs' && spec.tab === 'usage')) {
      this.stopUsagePolling();
    }
    this.setState({ modal: spec, extraModal: null });
  };

  openExtraModal = (spec: ModalSpec): void => {
    this.closePopover();
    this.setState({ extraModal: spec });
  };

  closeModal = (): void => {
    if (this.state.extraModal) {
      this.setState({ extraModal: null });
      return;
    }
    this.stopUsagePolling();
    this.setState({ modal: null });
    this.returnFocusEl?.focus?.({ preventScroll: true });
    this.returnFocusEl = null;
  };

  closeAll = (): void => {
    this.closePopover();
    this.stopUsagePolling();
    this.setState({ modal: null, extraModal: null });
  };

  confirm = (title: string, detail: string, yesLabel: string, onConfirm: () => Promise<void> | void): void => {
    const spec: ModalSpec = { kind: 'confirm', title, detail, yesLabel, onConfirm };
    if (this.state.modal) this.openExtraModal(spec);
    else this.openModal(spec);
  };

  renameDialog = (title: string, value: string, onSubmit: (val: string) => Promise<void> | void): void => {
    const spec: ModalSpec = { kind: 'rename', title, value, onSubmit };
    if (this.state.modal) this.openExtraModal(spec);
    else this.openModal(spec);
  };

  // ==================== 成员、权限与协作方式 ====================
  changeMember = async (op: Record<string, any>): Promise<void> => {
    const thread = await this.api('member', { id: this.id, ...op });
    this.refreshThreads(thread);
    if (this.busy && ['lead', 'update', 'remove'].includes(op.action)) {
      this.notice('修改将在下一轮生效');
    }
  };

  setStrategy = async (strategy: string): Promise<void> => {
    await this.ensureRoom();
    await this.patchThread(this.id, { strategy });
    if (this.busy) this.notice('协作方式从下一轮生效');
  };

  setPermissionPreset = async (presetId: string): Promise<void> => {
    const pr = permissionPresets.find((x: any) => x.id === presetId);
    if (!pr) return;
    await this.ensureRoom();
    const updated = await this.api('patch', { id: this.id, permission_mode: pr.mode, approval_policy: pr.approval });
    this.refreshThreads(updated);
    if (this.busy) {
      this.notice(`已设为「${pr.label}」，从下一轮或下次审批生效`);
    } else if (
      this.lead &&
      !capability(this.lead, pr.mode, this.conn(this.lead), effectiveApproval(this.lead, this.thread, this.state.config)).allowed
    ) {
      this.notice('当前主 Agent 不适用该模式，请切换主 Agent 或在开头 @ 可用成员。');
    } else {
      this.notice(`已统一应用「${pr.label}」权限策略`);
    }
  };

  setMemberApproval = async (memberId: string, approvalPolicy: string): Promise<void> => {
    if (!memberId || !this.id) return;
    await this.changeMember({ action: 'update', member_id: memberId, approval_policy: approvalPolicy || 'inherit' });
    this.notice('已更新成员权限');
  };

  // ==================== 设置、额度、连接与剧本 ====================
  openSettings = (tab = 'general'): void => {
    if (this.state.plugin) {
      this.api('desktop', { id: this.id, settings: 'connections' }).catch(this.fail);
      return;
    }
    const alreadySame = this.state.modal?.kind === 'prefs' && this.state.modal.tab === tab;
    this.openModal({ kind: 'prefs', tab });
    if (tab === 'storage' && !this.state.storageInfo) {
      this.api('storage').then((data) => this.setState({ storageInfo: data })).catch(this.fail);
    }
    if (tab === 'tools' && !this.state.localTools) {
      this.api('tools.list').then((data) => this.setState({ localTools: data })).catch(this.fail);
    }
    if (tab === 'playbooks' && !this.playbooksLoaded) {
      this.playbooksLoaded = true;
      this.api('playbooks.list')
        .then((data) => this.setState({ playbooks: data || [] }))
        .catch((e) => { this.playbooksLoaded = false; this.fail(e); });
    }
    if (tab === 'usage' && !alreadySame) this.startUsagePolling();
  };

  openUsageModal = (): void => {
    this.openModal({ kind: 'usage' });
    this.startUsagePolling();
  };

  stopUsagePolling = (): void => {
    if (this.usagePollTimer) {
      clearInterval(this.usagePollTimer);
      this.usagePollTimer = null;
    }
  };

  startUsagePolling = (): void => {
    this.stopUsagePolling();
    this.refreshUsage(true).catch(() => {});
    this.usagePollTimer = window.setInterval(() => {
      const active =
        this.state.modal?.kind === 'usage' ||
        (this.state.modal?.kind === 'prefs' && this.state.modal.tab === 'usage');
      if (!active) {
        this.stopUsagePolling();
        return;
      }
      if (!document.hidden && !this.state.usageLoading) {
        this.refreshUsage(true).catch(() => {});
      }
    }, 30000);
  };

  refreshUsage = async (force = false): Promise<void> => {
    if (this.state.usageLoading) return;
    this.setState({ usageLoading: true });
    try {
      const result = await this.api('usage', { force, range: this.state.ledgerRange });
      const patch: Partial<StoreState> = {
        usage: result.items || [],
        usageDetail: result,
      };
      if (result.ledger?.range === this.state.ledgerRange) patch.ledger = result.ledger;
      this.setState(patch);
    } finally {
      this.setState({ usageLoading: false });
    }
  };

  setUsageTab = (tab: 'quotas' | 'ledger'): void => {
    this.setState({ usageTab: tab });
    if (tab === 'ledger') {
      this.api('usage.ledger', { range: this.state.ledgerRange })
        .then((ledger) => this.setState({ ledger }))
        .catch(() => {});
    }
  };

  setLedgerRange = async (range: 'today' | 'week' | 'month' | 'all'): Promise<void> => {
    this.setState({ ledgerRange: range });
    const ledger = await this.api('usage.ledger', { range });
    if (this.state.ledgerRange === range) this.setState({ ledger });
  };

  saveConfig = async (patch: Record<string, any>): Promise<void> => {
    const config = await this.api('config', patch);
    this.setState({ config });
    this.applyTheme();
  };

  refreshConnection = async (id: string): Promise<void> => {
    this.setState({ refreshingConnId: id });
    try {
      const r = await this.api('connection.refresh', { connection_id: id });
      this.notice(r.error || '模型列表已刷新');
    } finally {
      this.setState({ refreshingConnId: '' });
      await this.reload();
    }
  };

  runDiscover = async ({ query = '', force = false, includeRegistry = false } = {}): Promise<void> => {
    const seq = ++this.discoverSeq;
    const withReg = includeRegistry || this.state.discoverWithRegistry;
    if (includeRegistry) this.setState({ discoverWithRegistry: true });
    if (force || !this.state.discoverItems.length) {
      this.setState({ discoverLoading: true, discoverError: '' });
    }
    try {
      const items = await this.api('agent.discover', { query, force, include_registry: withReg });
      if (seq !== this.discoverSeq) return;
      this.setState({ discoverItems: items || [], discoverLoading: false, discoverError: '' });
    } catch (e: any) {
      if (seq !== this.discoverSeq) return;
      this.setState({ discoverLoading: false, discoverError: e?.message || String(e) });
    }
  };

  openPlaybooks = async (): Promise<void> => {
    const list = await this.api('playbooks.list');
    this.playbooksLoaded = true;
    this.setState({ playbooks: list || [] });
    this.openModal({ kind: 'playbooks' });
  };

  openPlaybookEditor = (pb?: PlaybookItem | null): void => {
    this.openExtraModal({
      kind: 'playbook-editor',
      draft: pb
        ? {
            id: pb.id,
            name: pb.name || '',
            category: pb.category || 'custom',
            description: pb.description || '',
            steps: (pb.steps || []).map((st) => ({ ...st })),
          }
        : {
            id: '',
            name: '',
            category: 'custom',
            description: '',
            steps: [
              { title: '拆解任务与资料准备', role: '主控/调研', instruction: '梳理目标约束并汇总输入材料与参考要点', expected_artifact: '', verify_mode: 'human' },
              { title: '执行与交叉核验交付', role: '执行与审阅', instruction: '完成核心产出并由主控核对质量后统一交付', expected_artifact: '', verify_mode: 'human' },
            ],
          },
    });
  };

  savePlaybook = async (draft: { id: string; name: string; category: string; description: string; steps: any[] }): Promise<void> => {
    if (!draft.name.trim()) { this.notice('请填写剧本名称'); return; }
    if (draft.steps.some((st) => !st.title?.trim() || !st.instruction?.trim())) {
      this.notice('请完善每个步骤的标题和要求');
      return;
    }
    await this.api('playbooks.save', {
      id: draft.id || undefined,
      name: draft.name.trim(),
      category: draft.category,
      description: draft.description.trim(),
      steps: draft.steps,
    });
    const list = await this.api('playbooks.list');
    this.setState({ playbooks: list || [], extraModal: null });
    this.notice('已保存剧本');
  };

  deletePlaybook = async (pbId: string): Promise<void> => {
    const res = await this.api('playbooks.remove', { playbook_id: pbId });
    this.setState({ playbooks: res.items || (await this.api('playbooks.list')) });
    this.notice('已删除剧本');
  };

  restorePlaybooks = async (): Promise<void> => {
    const res = await this.api('playbooks.restore');
    this.setState({ playbooks: res.items || (await this.api('playbooks.list')) });
    this.notice('已恢复默认剧本');
  };

  usePlaybook = async (pbId: string, topic: string): Promise<void> => {
    const id = this.id;
    const res = await this.api('playbooks.render', { playbook_id: pbId, topic });
    if (this.id !== id) return;
    this.closeModal();
    const next = this.state.composerText.trim() ? `${this.state.composerText}\n\n${res.text}` : res.text;
    this.setComposerText(next);
    requestAnimationFrame(() => this.composerEl?.focus());
    this.notice('已套用到输入框');
  };

  // ==================== 右侧面板统一控制 ====================
  showPanel = (which: PanelKind, taskId = ''): void => {
    this.previewWbVersion += 1;
    this.diffVersion += 1;
    this.detailVersion += 1;
    const lastPanel = which && which !== 'viewer' && this.state.panel && this.state.panel !== 'viewer'
      ? this.state.panel
      : this.state.lastPanel;
    const patch: Partial<StoreState> = {
      panel: which,
      lastPanel,
      taskId,
      extraMaterials: [],
      taskFiles: [],
      detail: null,
      annDraft: null,
      diffPending: false,
    };
    if (!which) patch.wbWide = false;
    if (which && window.innerWidth < 1080) patch.navOpen = false;
    if (!taskId) savePref('hidePanel', !which);
    this.setState(patch);
    if (taskId) this.loadTaskDetail(true);
    else if (which === 'diff') this.loadDiff().catch(this.fail);
    else if (which === 'files') this.loadWorkbench().catch(this.fail);
    else if (which === 'context') this.loadRules().catch(() => {});
    else if (which === 'side') this.loadSideChat().catch(() => {});
  };

  togglePanel = (panel: PanelKind): void => {
    this.showPanel(this.state.panel === panel && !this.state.taskId ? '' : panel);
  };

  loadTaskDetail = (immediate = false): void => {
    if (this.detailTimer) clearTimeout(this.detailTimer);
    if (!this.state.taskId || !this.id) return;
    const request = ++this.detailVersion;
    const id = this.id;
    const task_id = this.state.taskId;
    this.detailTimer = window.setTimeout(async () => {
      try {
        const t: TaskDetail = await this.api('detail', { id, task_id, limit: 120 });
        if (request !== this.detailVersion || task_id !== this.state.taskId || this.id !== id) return;
        const prior = this.state.detail;
        const changed = t.request?.id !== prior?.request?.id;
        if (
          prior?.id === t.id &&
          (prior.events?.length || 0) > 120 &&
          (prior.events_next_before || 0) < (t.events_next_before || 0) &&
          (prior.events_total || 0) >= (t.events_next_before || 0)
        ) {
          const offset = (t.events_next_before || 0) - (prior.events_next_before || 0);
          t.events = [...prior.events.slice(0, offset), ...t.events];
          t.events_next_before = prior.events_next_before;
          t.events_has_more = prior.events_has_more;
        }
        this.setState({ detail: t, ...(changed ? { extraMaterials: [] } : {}) });
      } catch (e) {
        this.fail(e);
      }
    }, immediate ? 0 : 80);
  };

  loadMoreDetailEvents = async (before: number): Promise<void> => {
    if (!this.id || !this.state.taskId || !this.state.detail) return;
    const { id } = this;
    const taskId = this.state.taskId;
    const prior = this.state.detail;
    const more = await this.api('detail', { id, task_id: taskId, limit: 120, before });
    if (this.id !== id || this.state.taskId !== taskId || this.state.detail !== prior) return;
    const seen = new Set((prior.events || []).map((e) => e.id));
    const older = (more.events || []).filter((e: any) => !seen.has(e.id));
    this.setState({
      detail: {
        ...prior,
        events: [...older, ...(prior.events || [])],
        events_has_more: more.events_has_more,
        events_next_before: more.events_next_before,
      },
    });
  };

  // ==================== Diff 与 Worktree ====================
  reviewScope = () => {
    const worktree_id = this.state.activeWorktree || '';
    const dirs = workspaceDirsOf(this.state.config, this.thread);
    const root = worktree_id || this.state.activeRoot === dirs[0] ? '' : (this.state.activeRoot || '');
    return { worktree_id, root };
  };

  scopeAnnotations = () => {
    const { worktree_id, root } = this.reviewScope();
    return (this.state.room?.annotations || []).filter(
      (a) => (a.worktree_id || '') === worktree_id && (a.root || '') === root,
    );
  };

  loadDiff = async (relative = ''): Promise<void> => {
    if (!this.id) return;
    const id = this.id;
    const seq = ++this.diffVersion;
    this.setState({ diffPending: true });
    try {
      const data = await this.api('diff', {
        id,
        relative,
        worktree_id: this.state.activeWorktree || '',
        root: this.state.activeWorktree ? '' : (this.state.activeRoot || ''),
      });
      if (this.id !== id || seq !== this.diffVersion || this.state.panel !== 'diff') return;
      const trees = await this.api('worktree.list', { id });
      if (this.id !== id || seq !== this.diffVersion || this.state.panel !== 'diff') return;
      this.setState({
        diff: data,
        room: this.state.room ? { ...this.state.room, worktrees: trees || [] } : this.state.room,
      });
    } catch (error) {
      if (this.id !== id || seq !== this.diffVersion || this.state.panel !== 'diff') return;
      this.setState({ diff: { error: '读取失败，请刷新重试。' } });
      throw error;
    } finally {
      if (seq === this.diffVersion) this.setState({ diffPending: false });
    }
  };

  attachDiff = async (): Promise<void> => {
    const diff = this.state.diff;
    if (this.state.diffPending || !diff?.selected_file || !diff.diff) {
      throw new Error('请等待所选文件的变更加载完成');
    }
    const id = this.id;
    const full = diff.truncated
      ? await this.api('diff', { id, relative: diff.selected_file, full: true, ...this.reviewScope() })
      : diff;
    if (
      id !== this.id ||
      diff !== this.state.diff ||
      this.state.diffPending ||
      full?.selected_file !== diff.selected_file ||
      full?.worktree_id !== diff.worktree_id
    ) {
      throw new Error('变更来源已切换，请重新选择');
    }
    if (full.truncated || !full.diff) throw new Error('无法读取完整 Diff，请改用导出补丁');
    await this.addMaterial({ kind: 'diff', name: diff.selected_file + '.diff', text: full.diff });
    if (this.state.small) this.showPanel('');
    this.composerEl?.focus();
  };

  // ==================== 产物工作台 ====================
  loadWorkbench = async (): Promise<void> => {
    if (!this.id) return;
    const id = this.id;
    const version = ++this.loadWbVersion;
    const baseWb = this.state.workbench || DEFAULT_WORKBENCH();
    this.setState({ workbench: { ...baseWb, loading: true } });
    try {
      const data = await this.api('artifacts.list', { id });
      if (this.id !== id || version !== this.loadWbVersion) return;
      const cur = this.state.workbench || DEFAULT_WORKBENCH();
      this.setState({
        workbench: {
          ...cur,
          loading: false,
          registered: data.registered || [],
          workspace: data.workspace || [],
          manifest: cur.saving ? cur.manifest : (data.manifest || { items: [], note: '' }),
        },
      });
    } catch (e) {
      if (version === this.loadWbVersion && this.state.workbench) {
        this.setState({ workbench: { ...this.state.workbench, loading: false } });
      }
      throw e;
    }
  };

  refreshWorkbench = async (): Promise<void> => {
    const p = this.state.workbench?.preview;
    const version = ++this.previewWbVersion;
    const prevVerId = p?.artifact?.current_version_id || '';
    const ref = await this.api('artifacts.refresh', { id: this.id }).catch(() => ({ changed: [] }));
    await this.loadWorkbench();
    if (version !== this.previewWbVersion) return;
    const changedCount = ref?.changed?.length || 0;
    if (p) {
      const updated = await this.api('artifacts.preview', { id: this.id, relative: p.relative, root: p.root || '' });
      if (version !== this.previewWbVersion || !this.state.workbench) return;
      const curVer = updated.artifact?.versions?.at(-1);
      const isFileChanged = updated.artifact?.current_version_id && updated.artifact.current_version_id !== prevVerId;
      const syncMsg = isFileChanged
        ? { changed: true, text: `检测到外部保存，已同步生成 v${curVer?.version_no || ''}（${shortTime(curVer?.created_at)}）` }
        : { changed: false, text: `已检查外部修改（${shortTime(new Date().toISOString())}），当前内容无变化` };
      this.setState({ workbench: { ...this.state.workbench, preview: updated, syncMsg } });
      this.notice(isFileChanged ? `已同步外部修改并生成 v${curVer?.version_no || ''}` : '已检查，未检测到新的外部修改');
      return;
    }
    this.notice(changedCount ? `检测到 ${changedCount} 项外部编辑并已生成新版本` : '已刷新，未检测到新的外部修改');
  };

  previewArtifact = async (relative: string, root = ''): Promise<void> => {
    const version = ++this.previewWbVersion;
    const res = await this.api('artifacts.preview', { id: this.id, relative, root });
    if (version !== this.previewWbVersion || this.state.panel !== 'files') return;
    const cur = this.state.workbench || DEFAULT_WORKBENCH();
    this.wbCsvAnchor = '';
    this.setState({
      workbench: { ...cur, subtab: 'files', preview: res, syncMsg: null },
      wbSheetIdx: 0,
      wbFocusAnn: '',
      wbAnnDraft: { start_line: 1, end_line: 1, start_sec: 0, end_sec: 0, page: 1, range: '', loc: '', comment: '' },
    });
  };

  selectCsvCell = (ref: string, shiftKey: boolean): void => {
    let range = ref;
    if (shiftKey && this.wbCsvAnchor && this.wbCsvAnchor !== ref) {
      range = `${this.wbCsvAnchor}:${ref}`;
    } else {
      this.wbCsvAnchor = ref;
    }
    this.setState({ wbAnnDraft: { ...this.state.wbAnnDraft, range } });
  };

  private manifestRev = 0;

  updateManifestDraft = (items?: any[], note?: string): void => {
    const wb = this.state.workbench;
    if (!wb) return;
    this.manifestRev += 1;
    const prev = wb.manifest || { items: [], note: '' };
    this.setState({
      workbench: {
        ...wb,
        manifest: {
          items: items !== undefined ? items : prev.items || [],
          note: note !== undefined ? note : prev.note || '',
        },
      },
    });
  };

  saveManifest = async (items: any[], note: string): Promise<boolean> => {
    const wb = this.state.workbench;
    const id = this.id;
    if (!wb || !id) return false;
    const rev = ++this.manifestRev;
    const payload = { id, items: items.map((item) => ({ ...item })), note };
    const saving = Promise.resolve(wb.saving).catch(() => {}).then(() => this.api('manifest.save', payload));
    this.setState({ workbench: { ...wb, manifest: { items, note }, saving } });
    try {
      const result = await saving;
      if (this.id !== id || !this.state.workbench) return false;
      // 仅当保存期间没有更新的本地编辑时才写回服务端返回，避免旧响应覆盖正在输入的字段
      if (this.state.workbench.saving === saving && this.manifestRev === rev) {
        this.setState({ workbench: { ...this.state.workbench, manifest: result, saving: undefined } });
      } else if (this.state.workbench.saving === saving) {
        this.setState({ workbench: { ...this.state.workbench, saving: undefined } });
      }
      return true;
    } catch (err) {
      if (this.state.workbench?.saving === saving) {
        this.setState({ workbench: { ...this.state.workbench, saving: undefined } });
        this.loadWorkbench().catch(this.fail);
      }
      throw err;
    }
  };

  // ==================== 多标签文件直看 Viewer ====================
  private upsertViewerTab(entry: ViewerTab, activate = true): void {
    const list = [...this.state.viewerTabs];
    const idx = list.findIndex((t) => t.id === entry.id);
    if (idx >= 0) list[idx] = { ...list[idx], ...entry };
    else {
      list.push(entry);
      if (list.length > 10) list.shift();
    }
    this.setState({
      viewerTabs: list,
      ...(activate ? { viewerTabId: entry.id } : {}),
    });
  }

  openFileInSidebar = async (ref: string, { allowExternal = false, allowDir = false, full = false } = {}): Promise<void> => {
    if (!this.id) return;
    const id = this.id;
    const seq = ++this.viewerSeq;
    const prev = this.state.panel && this.state.panel !== 'viewer' ? this.state.panel : (this.state.lastPanel || 'activity');
    const normRef = String(ref || '').replace(/^file:\/\/\//i, '').replace(/#L\d+.*$|:\d+.*$/, '').replace(/\//g, '\\').toLowerCase();
    const tabId = normRef || String(ref || 'file').toLowerCase();
    const shortTitle = String(ref || '').replace(/#L\d+.*$|:\d+.*$/, '').split(/[\\/]/).pop() || '文件预览';
    const dirMatch = [...this.allowedExternalDirs].some((d) => normRef.startsWith(d + '\\'));
    const alreadyAllowed = allowExternal || dirMatch || this.allowedExternalFiles.has(normRef) || this.allowedExternalFiles.has(String(ref || '').toLowerCase());

    this.setState({ lastPanel: prev });
    this.upsertViewerTab({
      id: tabId,
      ref,
      title: shortTitle,
      loading: true,
      full: !!full,
      mdRender: true,
      sheetIdx: 0,
      info: null,
      external: null,
      ambiguous: null,
      error: '',
    });
    this.showPanel('viewer');

    try {
      const info = await this.api('reference', { id, ref, allow_external: alreadyAllowed, full });
      if (this.id !== id) return;
      const isCurrent = seq === this.viewerSeq && this.state.panel === 'viewer';
      if (info.scope === 'external') {
        this.allowedExternalFiles.add(normRef);
        if (info.path) this.allowedExternalFiles.add(String(info.path).toLowerCase());
        if (allowDir && info.root) {
          this.allowedExternalDirs.add(String(info.root).replace(/[\\/]+$/, '').toLowerCase());
        }
      }
      const resolvedId = String(info.path || info.relative || tabId).replace(/\//g, '\\').toLowerCase();
      if (resolvedId !== tabId) {
        const list = this.state.viewerTabs.filter((t) => !(t.id === tabId && this.state.viewerTabs.some((x) => x.id === resolvedId)));
        const renamed = list.map((t) => (t.id === tabId ? { ...t, id: resolvedId } : t));
        this.setState({ viewerTabs: renamed });
      }
      this.upsertViewerTab(
        {
          id: resolvedId,
          ref,
          title: info.name || shortTitle,
          loading: false,
          full: !!full,
          mdRender: info.kind === 'markdown',
          sheetIdx: 0,
          info,
          external: null,
          ambiguous: null,
          error: '',
        },
        isCurrent,
      );
      if (isCurrent) {
        setTimeout(() => document.querySelector('#panel-body .line-selected')?.scrollIntoView({ block: 'center' }), 30);
      }
    } catch (err: any) {
      if (this.id !== id) return;
      const isCurrent = seq === this.viewerSeq && this.state.panel === 'viewer';
      if (err?.code === 'external_file' && err.meta) {
        this.upsertViewerTab({ id: tabId, ref, title: err.meta.name || shortTitle, loading: false, full: false, mdRender: false, sheetIdx: 0, info: null, external: err.meta, ambiguous: null, error: '' }, isCurrent);
        return;
      }
      if (err?.code === 'ambiguous_file' && err.meta) {
        this.upsertViewerTab({ id: tabId, ref, title: err.meta.query || shortTitle, loading: false, full: false, mdRender: false, sheetIdx: 0, info: null, external: null, ambiguous: err.meta, error: '' }, isCurrent);
        return;
      }
      this.upsertViewerTab({ id: tabId, ref, title: shortTitle, loading: false, full: false, mdRender: false, sheetIdx: 0, info: null, external: null, ambiguous: null, error: err?.message || '无法读取该文件' }, isCurrent);
    }
  };

  selectViewerTab = (tabId: string): void => {
    if (this.state.viewerTabs.some((t) => t.id === tabId)) {
      this.setState({ viewerTabId: tabId });
    }
  };

  closeViewerTab = (tabId: string): void => {
    const list = this.state.viewerTabs.filter((t) => t.id !== tabId);
    if (!list.length) {
      this.setState({ viewerTabs: [], viewerTabId: '' });
      this.showPanel(this.state.lastPanel || 'activity');
      return;
    }
    const nextId = this.state.viewerTabId === tabId ? list[list.length - 1].id : this.state.viewerTabId;
    this.setState({ viewerTabs: list, viewerTabId: nextId });
  };

  updateActiveViewer = (patch: Partial<ViewerTab>): void => {
    const cur = this.activeViewer;
    if (!cur) return;
    this.setState({
      viewerTabs: this.state.viewerTabs.map((t) => (t.id === cur.id ? { ...t, ...patch } : t)),
    });
  };

  // ==================== 共享状态卡与规则 ====================
  loadRules = async (): Promise<void> => {
    if (!this.id) return;
    const id = this.id;
    const rules = await this.api('rules', { id, root: this.state.activeRoot || '' });
    if (this.id === id) this.setState({ projectRules: rules || [] });
  };

  saveContextField = async (k: keyof SharedContext, rawValue: string): Promise<void> => {
    await this.ensureRoom();
    const id = this.id;
    const raw = String(rawValue || '').trim();
    const fields = { [k]: k === 'goal' ? raw : raw.split('\n').map((x) => x.trim()).filter(Boolean) };
    const expected = { [k]: this.contextOriginal?.[k] ?? (k === 'goal' ? '' : []) };
    const result = await this.api('context', { id, fields, expected });
    if (this.id !== id || !this.state.room) return;
    this.contextOriginal = { ...result };
    this.setState({
      ctxEditKey: '',
      room: { ...this.state.room, context: result },
    });
    this.notice('已保存');
  };

  // ==================== 侧边追问 ====================
  loadSideChat = async (): Promise<void> => {
    if (!this.id) return;
    const id = this.id;
    const data = await this.api('side.list', { id }).catch(() => null);
    if (!data || this.id !== id) return;
    const pendingSel = this.state.sideChat?.selection;
    this.setState({
      sideChat: {
        items: Array.isArray(data.items) ? data.items : [],
        selection: this.state.sideChat ? pendingSel ?? null : (data.selection || null),
        member_id: this.state.sideChat?.member_id || data.member_id || this.thread?.lead_id || '',
      },
    });
  };

  openSideChat = async (selection: SideChatState['selection'] = null): Promise<void> => {
    await this.ensureRoom();
    const base = this.state.sideChat || { items: [], selection: null, member_id: this.thread?.lead_id || '' };
    this.setState({ sideChat: { ...base, ...(selection ? { selection } : {}) } });
    this.showPanel('side');
    setTimeout(() => (document.getElementById('side-input') as HTMLTextAreaElement | null)?.focus(), 40);
  };

  askSideChat = async (text: string): Promise<boolean> => {
    if (this.state.sideAsking) return false;
    const clean = text.trim();
    if (!clean) return false;
    await this.ensureRoom();
    const id = this.id;
    const eligible = this.members.filter((p) => ['codex', 'pi', 'api'].includes(p.kind));
    const member_id =
      (eligible.find((p) => p.id === this.state.sideChat?.member_id) ||
        eligible.find((p) => p.id === this.thread?.lead_id) ||
        eligible[0])?.id || '';
    if (!member_id) {
      this.notice('请先添加支持只读追问的成员');
      return false;
    }
    const sel = this.state.sideChat?.selection || null;
    this.setState({
      sideChat: { ...(this.state.sideChat || { items: [], selection: sel, member_id }), member_id },
      sideAsking: true,
    });
    try {
      const next = await this.api('side.ask', { id, text: clean, member_id, selection: sel });
      if (this.id === id) this.setState({ sideChat: next });
      return true;
    } catch (err: any) {
      if (this.id !== id) return false;
      if (err?.code === 'confirm_required' && err.meta) {
        const m = err.meta;
        this.confirm(
          '确认向外部 API 发送侧边追问',
          `接收服务：${m.member_name}（${m.service} · ${m.model}）\n将附带：${m.has_excerpt ? '选中原文摘录' : ''}${m.has_excerpt && m.history_turns ? ' + ' : ''}${m.history_turns ? `最近 ${m.history_turns} 轮侧聊历史` : ''}\n请确认不包含敏感内容后再发送。`,
          '确认外发',
          async () => {
            if (this.id !== id) return;
            this.setState({ sideAsking: true });
            try {
              const okNext = await this.api('side.ask', { id, text: clean, member_id, selection: sel, confirm_external: true });
              if (this.id === id) this.setState({ sideChat: okNext });
            } finally {
              if (this.id === id) this.setState({ sideAsking: false });
            }
          },
        );
        return false;
      }
      throw err;
    } finally {
      if (this.id === id) this.setState({ sideAsking: false });
    }
  };

  clearSideChat = async (): Promise<void> => {
    if (!this.id) return;
    const id = this.id;
    const emptyState = await this.api('side.clear', { id });
    if (this.id === id) this.setState({ sideChat: emptyState });
  };

  // ==================== 快捷选目录/文件创建项目 ====================
  pickAndAssignFolders = async (asNewOnly = false): Promise<void> => {
    const dirs = await this.pickLocalFolders({ multi: true, title: '选择项目文件夹（按住 Ctrl 可多选）' });
    if (!dirs.length) return;
    if (asNewOnly) this.closeAll();
    if (dirs.length > 1) {
      const saved = await this.api('project.save', { folders: dirs });
      const projects = await this.api('projects').catch(() => this.state.projects);
      this.setState({ projects });
      if (asNewOnly) {
        await this.createRoom(saved.folders[0], { workspaces: saved.folders, project_id: saved.id, project_name: saved.name });
      } else {
        await this.applyWorkspace(saved.folders[0], false, { workspaces: saved.folders, project_id: saved.id, project_name: saved.name });
      }
      return;
    }
    if (asNewOnly) await this.createRoom(dirs[0]);
    else await this.applyWorkspace(dirs[0], false);
  };

  pickAndAssignFiles = async (asNewOnly = false): Promise<void> => {
    const files = await this.pickLocalFiles({ multi: true, title: '选择本地文件以创建项目' });
    if (!files.length) return;
    const dirs = dedupPaths(files.map(parentDirOf));
    if (!dirs.length) { this.notice('无法解析所选文件的目录'); return; }
    const name = files.length === 1 ? baseName(files[0]) : `${baseName(dirs[0])}（${files.length} 文件）`;
    const saved = await this.api('project.save', { name, folders: dirs, files });
    const projects = await this.api('projects').catch(() => this.state.projects);
    this.setState({ projects });
    if (asNewOnly) {
      this.closeAll();
      await this.createRoom(saved.folders[0], { workspaces: saved.folders, project_id: saved.id, project_name: saved.name, project_files: saved.files });
    } else {
      await this.applyWorkspace(saved.folders[0], false, { workspaces: saved.folders, project_id: saved.id, project_name: saved.name, project_files: saved.files });
    }
  };
}

export function useStore<T>(store: StudioStore, selector: (s: StoreState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(store.getSnapshot()));
}

export function useStoreState(store: StudioStore): StoreState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
