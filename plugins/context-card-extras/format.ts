import type { GitStatusRow } from "./contracts";

export interface BranchView {
  name: string;
  /** e.g. "4 ahead of main", or null when even with its merge base. */
  detail: string | null;
}

export function branchView(row: GitStatusRow | undefined): BranchView | null {
  if (!row || row.outcome !== "available" || !row.workspace) return null;
  const { branch, checkout, mergeBase } = row.workspace;
  const name = branch?.currentBranch ?? checkout?.branchName ?? (checkout?.headSha ? checkout.headSha.slice(0, 7) : null);
  if (!name) return null;
  const ahead = mergeBase?.aheadCount ?? 0;
  const behind = mergeBase?.behindCount ?? 0;
  const base = mergeBase?.mergeBaseBranch;
  const parts = [ahead ? `${ahead} ahead` : null, behind ? `${behind} behind` : null].filter(Boolean);
  const detail = parts.length && base && base !== name ? `${parts.join(", ")} of ${base}` : parts.length ? parts.join(", ") : null;
  return { name, detail };
}

export type ParentNotifications = "auto" | "stuck" | "off";

/** Labels follow bb's own CLI help for --parent-notifications. */
export const NOTIFY_OPTIONS: readonly { value: ParentNotifications; label: string }[] = [
  { value: "auto", label: "Every outcome" },
  { value: "stuck", label: "Only when stuck" },
  { value: "off", label: "Off" },
];
