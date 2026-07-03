import { useCallback, useEffect, useState } from "react";
import { formatError } from "../api/errors";
import type { LogFileSummary } from "../api/types";
import { EmptyState } from "../components/EmptyState";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingBlock } from "../components/LoadingBlock";
import { LogViewer } from "../components/LogViewer";
import { listLogs, tauriAvailable } from "../tauri/commands";
import type { Navigate } from "../navigation";

interface Props {
  profileId?: string;
  navigate: Navigate;
}

const KIND_LABEL: Record<string, string> = {
  service: "服务",
  browser: "浏览器",
  detection: "检测",
};

export function LogsPage({ profileId }: Props) {
  const [logs, setLogs] = useState<LogFileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const items = await listLogs(profileId);
      setLogs(items);
      setSelected((cur) => {
        if (cur && items.some((l) => l.path === cur)) return cur;
        return items[0]?.path ?? null;
      });
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  if (!tauriAvailable()) {
    return (
      <EmptyState
        title="日志需在桌面应用内查看"
        hint="浏览器开发模式无法访问本地日志文件。"
      />
    );
  }

  return (
    <section className="page">
      <div className="page__toolbar">
        <h3 className="page__subtitle">
          {profileId ? "Profile 日志" : "全部日志"}
        </h3>
        <div className="toolbar__spacer" />
        <button className="btn btn--ghost" onClick={() => void load()}>
          刷新
        </button>
      </div>

      <ErrorBanner error={error} onRetry={() => void load()} />

      {loading ? (
        <LoadingBlock label="加载日志列表…" />
      ) : logs.length === 0 ? (
        <EmptyState title="暂无日志" hint="启动 Profile 或运行检测后会生成日志。" />
      ) : (
        <div className="logs-layout">
          <ul className="logs-list">
            {logs.map((log) => (
              <li key={log.path}>
                <button
                  className={`logs-list__item${
                    selected === log.path ? " logs-list__item--active" : ""
                  }`}
                  onClick={() => setSelected(log.path)}
                >
                  <span className="logs-list__kind">
                    {KIND_LABEL[log.kind] ?? log.kind}
                  </span>
                  <span className="logs-list__name">{baseName(log.path)}</span>
                  <span className="logs-list__meta muted">
                    {formatSize(log.sizeBytes)} · {formatTime(log.updatedAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="logs-detail">
            {selected ? (
              <LogViewer path={selected} key={selected} />
            ) : (
              <EmptyState title="选择左侧日志查看内容" />
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function baseName(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}
