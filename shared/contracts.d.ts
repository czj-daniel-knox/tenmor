// Tenmor 核心领域契约类型声明（零运行时开销，供 JSDoc / tsc --noEmit / 编辑器智能提示使用）

export type PermissionMode = 'workspace-write' | 'read-only' | 'worktree';
export type ApprovalPolicy = 'ask' | 'auto-edit' | 'full-auto';
export type StrategyMode = 'auto' | 'solo' | 'confirm';
export type EngineKind = 'antigravity' | 'codex' | 'pi' | 'acp' | 'api';
export type ConnectorCategory = 'protocol' | 'desktop-bridge' | 'api' | 'local-tool';
export type LocalToolPrivilege = 'view' | 'open' | 'exec';
export type TaskPhase = 'plan' | 'direct' | 'work' | 'verify' | 'clarify' | 'watch';
export type TaskStatus =
  | 'queued'
  | 'running'
  | 'attention'
  | 'completed'
  | 'failed'
  | 'blocked'
  | 'cancelled'
  | 'declined'
  | 'quota'
  | 'paused';

export interface ModelPricing {
  inputPer1M?: number;
  outputPer1M?: number;
  cachePer1M?: number;
  currency?: 'CNY' | 'USD' | string;
}

export interface ModelOption {
  id: string;
  name: string;
  levels?: string[];
  levelNames?: Record<string, string>;
  defaultLevel?: string;
  default?: boolean;
  provider?: string;
}

export interface Connection {
  id: string;
  kind: EngineKind;
  name: string;
  builtin?: boolean;
  disabled?: boolean;
  status: 'ready' | 'detected' | 'missing' | 'login' | 'error' | 'unknown';
  source?: string;
  error?: string;
  models: ModelOption[];
  defaultModel: string;
  defaultEffort: string;
  transport?: 'auto' | 'codex' | 'cli' | 'acp' | 'desktop';
  url?: string;
  hasKey?: boolean;
  pricing?: ModelPricing;
  executable?: string;
  args?: string[];
  desktopReady?: boolean;
  updated_at?: string;
}

export interface LocalToolApp {
  id: string;
  name: string;
  category: 'code' | 'document' | 'spreadsheet' | 'image' | 'audio' | 'video' | 'pdf' | 'other';
  privilege: LocalToolPrivilege;
  executable: string;
  argsTemplate?: string[];
  extensions: string[];
  detected?: boolean;
  builtin?: boolean;
}

export interface WorkspaceBinding {
  id: string;
  projectRoot: string;
  repositoryRoot: string;
  worktreePath: string;
  baseCommit: string;
  branch: string;
  memberId: string;
  sessionId?: string;
  state: 'active' | 'dirty' | 'clean' | 'merged' | 'missing' | 'removed';
  createdAt: string;
  updatedAt?: string;
}

export interface Participant {
  id: string;
  connection_id: string;
  kind: EngineKind;
  name: string;
  model: string;
  effort: string;
  session_id: string;
  driver: string;
  approval_policy?: ApprovalPolicy | 'inherit';
  isolated?: boolean;
  worktree_id?: string;
  worktree_path?: string;
}

export interface Thread {
  thread_id: string;
  title: string;
  workspace: string;
  workspaces?: string[];
  project_id?: string;
  project_name?: string;
  project_files?: string[];
  forked_from?: { thread_id: string; title?: string; message_id?: string };
  unassigned?: boolean;
  participants: Participant[];
  lead_id: string;
  lead?: string;
  pending_lead_id?: string;
  strategy: StrategyMode;
  permission_mode: PermissionMode;
  approval_policy?: ApprovalPolicy;
  status: string;
  archived: boolean;
  pinned: boolean;
  bookmarks?: string[];
  created_at: string;
  updated_at: string;
}

export interface TaskAttempt {
  attempt_id: string;
  started_at: string;
  ended_at?: string;
  status: TaskStatus;
  member_id: string;
  model?: string;
  effort?: string;
  error?: string;
}

export type ArtifactKind = 'code' | 'markdown' | 'document' | 'spreadsheet' | 'image' | 'audio' | 'video' | 'pdf' | 'other';
export type ArtifactStorageMode = 'reference' | 'snapshot' | 'external';

export interface ArtifactVersion {
  version_id: string;
  version_no: number;
  storage: ArtifactStorageMode;
  hash: string;
  bytes: number;
  mtime_ms: number;
  snapshot_path?: string;
  recoverable: boolean;
  external_ref?: string;
  source: 'agent' | 'user' | 'external-edit' | 'workspace';
  source_run_id?: string;
  source_task_id?: string;
  source_member_name?: string;
  note?: string;
  created_at: string;
}

export interface Artifact {
  id: string;
  thread_id: string;
  name: string;
  relative: string;
  root: string;
  kind: ArtifactKind;
  mime: string;
  current_version_id: string;
  versions: ArtifactVersion[];
  stale_external?: boolean;
  pinned_manifest?: boolean;
  updated_at: string;
  created_at: string;
}

export type AnnotationAnchor =
  | { type: 'text-range'; start_line: number; end_line: number; side?: 'new' | 'old' | 'context' }
  | { type: 'region'; x: number; y: number; w: number; h: number; unit?: 'percent' | 'px' }
  | { type: 'time-range'; start_sec: number; end_sec: number }
  | { type: 'page-region'; page: number; x?: number; y?: number; w?: number; h?: number }
  | { type: 'cell-range'; sheet?: string; range: string }
  | { type: 'whole'; label?: string };

export interface ReviewAnnotation {
  id: string;
  thread_id: string;
  file: string;
  artifact_id?: string;
  version_id?: string;
  anchor?: AnnotationAnchor;
  side: 'new' | 'old' | 'context';
  start_line: number;
  end_line: number;
  snippet: string;
  comment: string;
  base_head: string;
  root?: string;
  worktree_id?: string;
  target_member_id?: string;
  source_task_id?: string;
  rework_run_id?: string;
  status: 'open' | 'sent' | 'responded' | 'resolved';
  created_at: string;
  updated_at: string;
}

export interface DeliveryCheck {
  id: string;
  task_id?: string;
  attempt_id?: string;
  artifact_id?: string;
  version_id?: string;
  label: string;
  required: boolean;
  source: 'command' | 'human' | 'review' | 'system';
  status: 'pending' | 'passed' | 'failed' | 'stale' | 'unknown' | 'not_applicable';
  detail?: string;
  exit_code?: number;
  updated_at: string;
}

export interface DeliveryEvidence {
  total_tasks: number;
  completed_tasks: number;
  failed_tasks: number;
  blocked_tasks: number;
  commands_run: number;
  commands_failed: number;
  verify_commands_run?: number;
  verify_commands_failed?: number;
  files_touched: string[];
  unverified_items: string[];
  execution_state: 'completed' | 'partial' | 'failed' | 'running';
  review_state: 'approved' | 'pending' | 'failed' | 'not_applicable';
  verification_state: 'passed' | 'failed' | 'pending' | 'unverified' | 'stale' | 'not_applicable';
  checks: DeliveryCheck[];
  human_signoff?: { status: 'approved' | 'rejected'; note?: string; at: string; version_ids?: string[] } | null;
  verified: boolean;
}

export interface UsageSlot {
  provider: 'codex' | 'antigravity' | 'pi' | 'api' | string;
  id: string;
  label: string;
  group?: string;
  windowName?: string;
  used: number;
  minutes?: number;
  resets?: number | string;
  source?: string;
}

export interface ProviderQuotaSummary {
  provider: string;
  name: string;
  kind: EngineKind;
  status: 'ok' | 'unavailable' | 'error' | 'login' | 'unsupported';
  source: string;
  updatedAt: number;
  error?: string;
  note?: string;
  buckets: UsageSlot[];
  balance?: { available: boolean; entries: Array<{ currency: string; total: number; granted?: number; toppedUp?: number }> } | null;
}

export interface PlaybookStep {
  title: string;
  role: string;
  instruction: string;
  expected_artifact?: string;
  verify_mode?: 'command' | 'human' | 'none';
}

export interface Playbook {
  id: string;
  name: string;
  category: 'research' | 'media' | 'document' | 'code' | 'custom';
  description: string;
  builtin?: boolean;
  steps: PlaybookStep[];
  created_at?: string;
  updated_at?: string;
}

export interface ApprovalRequest {
  id: string;
  type: 'permission' | 'materials' | 'question' | 'dispatch' | 'clarify' | 'decision';
  title: string;
  detail?: string;
  command?: string;
  impact?: string;
  options?: Array<string | { label: string; value?: string; description?: string }>;
  text?: string;
  model?: string;
  service?: string;
  wanted?: string[];
  available?: Array<{ id: string; name: string; kind: string; bytes: number; hash?: string }>;
  preselected?: string[];
  includeContext?: boolean;
}

export interface ProjectRuleFile {
  name: string;
  path: string;
  scope: string;
  bytes: number;
  preview: string;
}
