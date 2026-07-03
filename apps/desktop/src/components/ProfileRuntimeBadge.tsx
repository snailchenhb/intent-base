import type { ProfileStatus } from "../api/types";

interface Props {
  status: ProfileStatus;
  pid?: number | null;
  lastError?: string | null;
}

const LABELS: Record<ProfileStatus, string> = {
  stopped: "已停止",
  starting: "启动中…",
  running: "运行中",
  stopping: "停止中…",
  failed: "失败",
};

const MODIFIERS: Record<ProfileStatus, string> = {
  stopped: "badge--offline",
  starting: "badge--checking",
  running: "badge--online",
  stopping: "badge--checking",
  failed: "badge--error",
};

/**
 * Stage 2 runtime status pill. Shows the pid while running and surfaces the
 * last error message (as a tooltip) when a launch failed.
 */
export function ProfileRuntimeBadge({ status, pid, lastError }: Props) {
  const label = LABELS[status];
  const showPid = status === "running" && typeof pid === "number";
  const title = status === "failed" && lastError ? lastError : undefined;

  return (
    <span className={`badge ${MODIFIERS[status]}`} title={title}>
      {label}
      {showPid ? ` · pid ${pid}` : ""}
    </span>
  );
}
