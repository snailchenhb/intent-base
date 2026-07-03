import { useCallback, useEffect, useState } from "react";
import { listProfiles } from "../api/client";
import { formatError } from "../api/errors";
import type { ProfileSummary } from "../api/types";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingBlock } from "../components/LoadingBlock";
import { useAppState, type ServiceConnState } from "../state/appState";
import { useProfileRuntimePolling } from "../state/polling";
import type { Navigate } from "../navigation";

interface Props {
  navigate: Navigate;
}

const SERVICE_LABEL: Record<ServiceConnState, string> = {
  checking: "检测中…",
  online: "在线",
  offline: "离线",
  error: "错误",
};

export function DashboardPage({ navigate }: Props) {
  const { service } = useAppState();
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await listProfiles();
      setProfiles(result.items);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const { runtime } = useProfileRuntimePolling(profiles, true);

  const runningCount = profiles.filter(
    (p) => (runtime[p.id]?.status ?? p.status) === "running"
  ).length;

  return (
    <section className="page">
      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-card__label">服务状态</span>
          <span className={`stat-card__value stat-card__value--${service.state}`}>
            {SERVICE_LABEL[service.state]}
          </span>
          {service.health && (
            <span className="muted">
              {service.health.service} · {service.health.version}
            </span>
          )}
        </div>
        <div className="stat-card">
          <span className="stat-card__label">Profile 总数</span>
          <span className="stat-card__value">{profiles.length}</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__label">运行中</span>
          <span className="stat-card__value">{runningCount}</span>
        </div>
      </div>

      <ErrorBanner error={error} onRetry={() => void load()} />

      <div className="card">
        <div className="card__header">
          <h3>快捷操作</h3>
        </div>
        <div className="dashboard__actions">
          <button className="btn" onClick={() => navigate({ name: "profiles" })}>
            管理 Profiles
          </button>
          <button
            className="btn btn--ghost"
            onClick={() => navigate({ name: "reports" })}
          >
            查看报告
          </button>
          <button
            className="btn btn--ghost"
            onClick={() => navigate({ name: "logs" })}
          >
            查看日志
          </button>
          <button
            className="btn btn--ghost"
            onClick={() => navigate({ name: "settings" })}
          >
            设置
          </button>
        </div>
      </div>

      {loading && <LoadingBlock label="加载概览…" />}
    </section>
  );
}
