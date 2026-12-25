import type {
  ApprovalPolicy,
  ApprovalRequest,
  Artifact,
  Connection,
  DeliveryEvidence,
  EngineKind,
  LocalToolApp,
  ModelOption,
  Participant,
  PermissionMode,
  Playbook,
  PlaybookStep,
  ProjectRuleFile,
  ProviderQuotaSummary,
  ReviewAnnotation,
  StrategyMode,
  TaskPhase,
  TaskStatus,
  Thread,
  UsageSlot,
  WorkspaceBinding,
} from '../contracts.d.ts';

export type {
  ApprovalPolicy,
  ApprovalRequest,
  Artifact,
  Connection,
  DeliveryEvidence,
  EngineKind,
  LocalToolApp,
  ModelOption,
  Participant,
  PermissionMode,
  Playbook,
  PlaybookStep,
  ProjectRuleFile,
  ProviderQuotaSummary,
  ReviewAnnotation,
  StrategyMode,
  TaskPhase,
  TaskStatus,
  Thread,
  UsageSlot,
  WorkspaceBinding,
};

export interface StudioBridge {
  api: (action: string, payload?: Record<string, any>) => Promise<any>;
  watch: (
    cursor: string | number,
    onEvent: (event: StreamEvent) => void,
    onOnline: (online: boolean) => void,
  ) => void;
  plugin: boolean;
  session?: string | null;
  settings?: string | null;
  theme?: string;
  openLink?: (url: string) => Promise<any> | void;
  hostPickFolders?: ((opts: { multi?: boolean; title?: string }) => Promise<string[] | null>) | null;
  hostPickFiles?: ((opts: { multi?: boolean; title?: string }) => Promise<string[] | null>) | null;
}

export interface StreamEvent {
  type: string;
  id?: string;
  cursor?: string | number;
  data?: any;
}

export interface SavedProject {
  id: string;
  name: string;
  folders: string[];
  files?: string[];
  updated_at?: string;
}

export interface KnownWorkspace {
  name: string;
  path: string;
}

export interface StudioConfig {
  strategy?: StrategyMode;
  lead_provider?: string;
  permission_mode?: PermissionMode;
  approval_policy?: ApprovalPolicy;
  auto_open_codex?: boolean;
  reuse_codex_session?: boolean;
  recent_workspaces?: string[];
  projects?: SavedProject[];
  theme?: 'system' | 'light' | 'dark';
  reduce_motion?: boolean;
  enter_send?: boolean;
  show_activity?: boolean;
  save_drafts?: boolean;
  default_workspace?: string;
  app_workspace?: string;
  last_thread?: string;
}

export interface MaterialMeta {
  id: string;
  name: string;
  kind: string;
  bytes: number;
  hash?: string;
  mime?: string;
  data?: string;
  text?: string;
}

export interface QuoteItem {
  id: string;
  message_id: string;
  author: string;
  excerpt: string;
  comment: string;
}

export interface ChatMessage {
  id: string;
  thread_id: string;
  timestamp: string;
  edited_at?: string;
  sender: string;
  role: string;
  kind: string;
  model?: string;
  reasoning_effort?: string;
  duration_ms?: number | null;
  session_id?: string;
  title?: string;
  summary?: string;
  participant_id?: string;
  display_name?: string;
  run_id?: string;
  task_id?: string;
  attachments?: MaterialMeta[];
  quotes?: QuoteItem[];
  files?: string[];
  verification?: string;
  next_step?: string;
  status?: string;
}

export interface TaskBrief {
  id: string;
  run_id: string;
  member_id: string;
  name: string;
  kind: EngineKind | string;
  model?: string;
  effort?: string;
  actualModel?: string;
  actualEffort?: string;
  title: string;
  step?: string;
  phase: TaskPhase | string;
  status: TaskStatus | string;
  started_at?: string;
  updated_at?: string;
  ended_at?: string;
  created_at?: string;
  files?: string[];
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    cachedInputTokens?: number;
    thoughtTokens?: number;
    totalTokens?: number;
    partial?: boolean;
  };
  number?: number;
  artifact_ids?: string[];
  attempt_id?: string;
  integratedReview?: boolean;
  canMergeReview?: boolean;
  usedContext?: { fields?: string[]; updated_at?: string };
  audit?: { mode: string; at: string; attachments?: number; body_length?: number };
  worktree_id?: string;
  attention?: string;
  requestTitle?: string;
  request?: ApprovalRequest & { canRemember?: boolean; scopeKey?: string };
  error?: string;
  recoverable?: boolean;
  issuesCount?: number;
  commandsRun?: number;
  commandsFailed?: number;
}

export interface TaskDetail extends TaskBrief {
  instruction?: string;
  constraints?: string;
  contextSnapshot?: { text?: string; fields?: string[]; updated_at?: string } | null;
  evidence?: DeliveryEvidence;
  dependencies?: string[];
  handoff?: {
    inputs: TaskBrief[];
    next: TaskBrief[];
    source?: TaskBrief;
    questions: TaskBrief[];
    review?: TaskBrief;
  };
  accounting?: RunAccounting;
  events: Array<{
    id: string;
    kind?: string;
    title?: string;
    output?: string;
    status?: string;
    at?: string;
  }>;
  events_total?: number;
  events_has_more?: boolean;
  events_next_before?: number;
  followups?: FollowupItem[];
  resolvedBy?: string;
  sent?: MaterialMeta[];
  diff?: string;
  invalidQuestion?: boolean;
  unresolvedQuestion?: string;
  clarification?: { task_id: string; title: string; question: string };
  result?: string;
  plan?: Array<{ id?: string; number?: number; member: string; title: string; review?: boolean }>;
  verification?: string;
  driver?: string;
  session_id?: string;
}

export interface RunAccounting {
  calls: number;
  dispatched: number;
  reported: number;
  complete: boolean;
  totalTokens: number;
  reusedChars?: number;
  addedChars?: number;
  baseline?: number;
}

export interface RunOverview {
  id: string;
  thread_id: string;
  title: string;
  created_at: string;
  ended_at?: string;
  updated_at?: string;
  status: string;
  lead_id?: string;
  error?: string;
  external?: boolean;
  from_task?: string;
  retry_of?: string;
  strategy?: string;
  accounting?: RunAccounting;
  merged?: number;
  checkPending?: boolean;
  contextFields?: string[];
  evidence?: DeliveryEvidence;
  tasks: TaskBrief[];
}

export interface FollowupItem {
  id: string;
  text: string;
  status: string;
  task_id?: string;
  bound_task_id?: string;
  forReview?: boolean;
  linked?: boolean;
  next_run_id?: string;
  error?: string;
  created_at?: string;
}

export interface SharedContext {
  thread_id?: string;
  goal?: string;
  decisions?: string[];
  contracts?: string[];
  modified_files?: string[];
  known_pitfalls?: string[];
  todos?: string[];
  updated_at?: string | null;
}

export interface ManifestItem {
  artifact_id: string;
  version_id: string;
  version_no: number;
  name: string;
  relative: string;
  root: string;
  kind: string;
  role?: string;
}

export interface ArtifactManifest {
  items: ManifestItem[];
  note: string;
}

export interface RoomData {
  thread: Thread & { live_run?: any; codex_session_id?: string };
  messages: ChatMessage[];
  context: SharedContext;
  runs: RunOverview[];
  followups: FollowupItem[];
  annotations: ReviewAnnotation[];
  worktrees: Array<WorkspaceBinding & { branch?: string; memberId?: string }>;
  artifacts: Artifact[];
  manifest: ArtifactManifest;
  busy: boolean;
}

export interface PendingAttentionItem {
  thread_id: string;
  thread_title: string;
  run_id: string;
  task_id: string;
  member_name: string;
  member_kind: string;
  task_title: string;
  status: string;
  attention?: string;
  request?: ApprovalRequest & { canRemember?: boolean; scopeKey?: string };
  detail?: string;
  updated_at?: string;
}

export interface UsageLedgerBucket {
  calls: number;
  input: number;
  output: number;
  cached: number;
  total: number;
  costs: Record<string, number>;
}

export interface UsageLedgerSummary {
  range: string;
  totals: Record<'today' | 'week' | 'month' | 'all', UsageLedgerBucket>;
  byConnection: Array<UsageLedgerBucket & { connection_id: string; name: string; kind: string }>;
  byModel: Array<UsageLedgerBucket & { connection_id: string; connection_name: string; kind: string; model: string }>;
}

export interface UsageDetailResponse {
  items: UsageSlot[];
  providers: ProviderQuotaSummary[];
  at?: number;
  ledger?: UsageLedgerSummary | null;
}

export interface LocalToolsConfig {
  apps: LocalToolApp[];
  rules: Array<{
    id: string;
    label: string;
    extensions: string[];
    preferredAppId: string;
  }>;
}

export interface PlaybookItem extends Playbook {
  modified?: boolean;
}

export interface WatchItem {
  watch_id: string;
  codex_session_id: string;
  codex_title: string;
  cwd?: string;
  thread_id: string;
  mode: 'handoff' | 'sync_only';
  status: string;
  last_codex_state: string;
  last_error?: string;
  trigger_result?: string;
  updated_at?: string;
}

export interface DiffFileEntry {
  path: string;
  old_path?: string;
  added: number;
  removed: number;
}

export interface DiffResult {
  is_git?: boolean;
  isolated_from_parent?: boolean;
  head?: string;
  total_files?: number;
  files?: DiffFileEntry[];
  selected_file?: string;
  diff?: string;
  truncated?: boolean;
  worktree_id?: string;
  root?: string;
  error?: string;
}

export interface DiffAnnotationDraft {
  file: string;
  side: 'new' | 'old' | 'context';
  line: number;
  snippet: string;
  text: string;
}

export interface WorkbenchPreview {
  mode: 'media' | 'office' | 'text' | 'external';
  officeKind?: 'docx' | 'xlsx';
  kind: string;
  mime?: string;
  name: string;
  relative: string;
  root: string;
  bytes: number;
  mediaUrl?: string;
  text?: string;
  truncated?: boolean;
  note?: string;
  docx?: any;
  xlsx?: any;
  opener?: string;
  openerId?: string;
  ruleId?: string;
  openers?: Array<{ id: string; name: string; category?: string }>;
  artifact?: Artifact | null;
}

export interface WorkbenchState {
  loading: boolean;
  registered: Artifact[];
  workspace: Array<{ name: string; relative: string; root: string; kind: string; bytes?: number }>;
  manifest: ArtifactManifest;
  filter: string;
  subtab: 'files' | 'manifest';
  preview: WorkbenchPreview | null;
  syncMsg?: { changed: boolean; text: string } | null;
  target?: string;
  saving?: Promise<any>;
}

export interface WorkbenchAnnDraft {
  start_line?: number;
  end_line?: number;
  start_sec?: number;
  end_sec?: number;
  page?: number;
  range?: string;
  loc?: string;
  comment?: string;
  region?: { x: number; y: number; w: number; h: number; unit: 'percent' };
}

export interface ViewerTab {
  id: string;
  ref: string;
  title: string;
  loading: boolean;
  full: boolean;
  mdRender: boolean;
  sheetIdx: number;
  info: any | null;
  external: any | null;
  ambiguous: any | null;
  error: string;
}

export interface SideChatItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  member_id?: string;
  member_name?: string;
  member_kind?: string;
  model?: string;
  at?: string;
}

export interface SideChatState {
  items: SideChatItem[];
  selection: { message_id?: string; author?: string; excerpt: string; comment?: string } | null;
  member_id: string;
}

export interface MessageSearchHit {
  message_id: string;
  thread_id: string;
  thread_title: string;
  project_name: string;
  unassigned: boolean;
  archived: boolean;
  sender: string;
  display_name: string;
  kind: string;
  timestamp: string;
  title: string;
  snippet: string;
  terms: string[];
}

export interface DiscoverAgentItem {
  id: string;
  name: string;
  protocol?: string;
  kind: string;
  detected?: boolean;
  supported?: boolean;
  alreadyAdded?: boolean;
  connectionId?: string;
  connectionDisabled?: boolean;
  builtinId?: string;
  summary?: string;
  location?: string;
  installHint?: string;
  executable?: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface PopoverRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export type PopoverSpec =
  | {
      kind: 'model';
      triggerKey: string;
      anchorRect: PopoverRect;
      participant: Partial<Participant>;
      connection: Connection;
      isDefault: boolean;
      mode: 'effort' | 'list';
      model: ModelOption | null;
    }
  | {
      kind: 'permission';
      triggerKey: string;
      anchorRect: PopoverRect;
    }
  | {
      kind: 'menu';
      name: string;
      triggerKey: string;
      anchorRect: PopoverRect;
      cls?: string;
      data?: any;
    };

export type ModalSpec =
  | { kind: 'prefs'; tab: string }
  | { kind: 'usage' }
  | { kind: 'members' }
  | { kind: 'playbooks' }
  | { kind: 'playbook-editor'; draft: { id: string; name: string; category: string; description: string; steps: PlaybookStep[] } }
  | { kind: 'search'; filter?: string }
  | { kind: 'projects' }
  | { kind: 'project-editor'; draft: { id: string; mode: 'create' | 'edit-saved' | 'edit-thread'; name: string; folders: string[]; files: string[]; showManual: boolean } }
  | { kind: 'pending-center' }
  | { kind: 'outline' }
  | { kind: 'file-search' }
  | { kind: 'skill-list' }
  | { kind: 'reference-threads' }
  | { kind: 'reference-messages'; room: RoomData }
  | { kind: 'snippet' }
  | { kind: 'preview'; attachment: MaterialMeta }
  | { kind: 'image-preview'; title: string; src: string }
  | { kind: 'confirm'; title: string; detail: string; yesLabel: string; onConfirm: () => Promise<void> | void }
  | { kind: 'rename'; title: string; value: string; onSubmit: (val: string) => Promise<void> | void }
  | { kind: 'conn'; connection: Connection | null; connKind: string }
  | { kind: 'tool-add' }
  | { kind: 'handoff'; packet: any }
  | { kind: 'wt-apply'; worktreeId: string; preview: any }
  | { kind: 'rule-preview'; rule: ProjectRuleFile }
  | { kind: 'watch-list'; sessions: any[] }
  | { kind: 'watch-pick'; session: any }
  | { kind: 'watch-detail'; watch: WatchItem };

export type PanelKind = '' | 'activity' | 'diff' | 'files' | 'context' | 'side' | 'viewer';
