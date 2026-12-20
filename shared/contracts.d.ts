// Tenmor 核心领域契约类型声明（零运行时开销，供 JSDoc / tsc --noEmit / 编辑器智能提示使用）

export type PermissionMode = 'workspace-write' | 'read-only' | 'worktree';
export type StrategyMode = 'auto' | 'solo' | 'confirm';
export type EngineKind = 'antigravity' | 'codex' | 'pi' | 'acp' | 'api';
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
  executable?: string;
  args?: string[];
  desktopReady?: boolean;
  updated_at?: string;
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
  isolated?: boolean;
  worktree_id?: string;
  worktree_path?: string;
}

export interface Thread {
  thread_id: string;
  title: string;
  workspace: string;
  unassigned?: boolean;
  participants: Participant[];
  lead_id: string;
  lead?: string;
  pending_lead_id?: string;
  strategy: StrategyMode;
  permission_mode: PermissionMode;
  status: string;
  archived: boolean;
  pinned: boolean;
  bookmarks?: string[];
  created_at: string;
  updated_at: string;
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

export interface ReviewAnnotation {
  id: string;
  thread_id: string;
  file: string;
  side: 'new' | 'old' | 'context';
  start_line: number;
  end_line: number;
  snippet: string;
  comment: string;
  base_head: string;
  worktree_id?: string;
  target_member_id?: string;
  source_task_id?: string;
  rework_run_id?: string;
  status: 'open' | 'sent' | 'responded' | 'resolved';
  created_at: string;
  updated_at: string;
}

export interface UsageSlot {
  provider: 'codex' | 'antigravity' | 'pi' | 'api' | string;
  id: string;
  label: string;
  used: number;
  minutes?: number;
  resets?: number | string;
  source?: string;
}

export interface DeliveryEvidence {
  total_tasks: number;
  completed_tasks: number;
  failed_tasks: number;
  blocked_tasks: number;
  commands_run: number;
  commands_failed: number;
  files_touched: string[];
  unverified_items: string[];
  verified: boolean;
}

export interface ProjectRuleFile {
  name: string;
  path: string;
  scope: string;
  bytes: number;
  preview: string;
}
