export const modes: Array<[string, string, string]>;
export const approvals: Array<[string, string, string]>;
export const strategies: Array<[string, string, string]>;
export const permissionPresets: Array<{
  id: string;
  label: string;
  mode: string;
  approval: string;
  brief: string;
}>;
export function capability(
  participant: any,
  mode: string,
  connection?: any,
  approval?: string,
): { allowed: boolean; note: string };
export function effectiveApproval(participant: any, thread: any, config: any): string;
export function currentPreset(
  mode: string,
  approval: string,
): { id: string; label: string; mode: string; approval: string; brief: string };
export function routingTarget(participants: any[], text: string): { target: string; text: string } | null;
