import { useCallback, useEffect, useMemo, useState } from "react";
import { listProfiles, listReportsHttp } from "../api/client";
import { formatError } from "../api/errors";
import type { ProfileSummary, ReportIndexEntry } from "../api/types";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingBlock } from "../components/LoadingBlock";
import { ReportComparePanel } from "../components/ReportComparePanel";
import { ReportTrendChart } from "../components/ReportTrendChart";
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
  const [reports, setReports] = useState<ReportIndexEntry[]>([]);
  const [compareProfileId, setCompareProfileId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const [profileResult, reportResult] = await Promise.allSettled([
      listProfiles(),
      listReportsHttp({ limit: 200 }),
    ]);

    let profileItems: ProfileSummary[] = [];
    const errors: string[] = [];

    if (profileResult.status === "fulfilled") {
      profileItems = profileResult.value.items;
    } else {
      errors.push(formatError(profileResult.reason));
    }

    if (reportResult.status === "fulfilled") {
      setReports(reportResult.value.items);
    } else {
      setReports([]);
      errors.push(formatError(reportResult.reason));
    }

    setProfiles(profileItems);
    setCompareProfileId((current) => {
      if (current) return current;
      const reportItems =
        reportResult.status === "fulfilled" ? reportResult.value.items : [];
      const withReports = profileItems.find((p) =>
        reportItems.some((r) => r.profileId === p.id)
      );
      return withReports?.id ?? profileItems[0]?.id ?? "";
    });
    setError(errors.length > 0 ? errors.join(" · ") : null);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const { runtime } = useProfileRuntimePolling(profiles, true);

  const runningCount = profiles.filter(
    (p) => (runtime[p.id]?.status ?? p.status) === "running"
  ).length;

  const profileNames = useMemo(() => {
    const map: Record<string, string> = {};
    profiles.forEach((p) => {
      map[p.id] = p.name;
    });
    return map;
  }, [profiles]);

  const reportStats = useMemo(() => {
    const failed = reports.filter((r) => r.status === "failed").length;
    const partial = reports.filter((r) => r.status === "partial").length;
    const success = reports.filter((r) => r.status === "success").length;
    const external = reports.filter(
      (r) => r.preset === "p1-external" || r.preset === "p0-external",
    );
    const externalTzOk = external.filter((r) => r.timezoneAligned === true).length;
    return { total: reports.length, failed, partial, success, external, externalTzOk };
  }, [reports]);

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
        <div className="stat-card">
          <span className="stat-card__label">检测报告</span>
          <span className="stat-card__value">{reportStats.total}</span>
          <span className="muted">
            成功 {reportStats.success} · 部分 {reportStats.partial} · 失败{" "}
            {reportStats.failed}
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-card__label">外部回归</span>
          <span className="stat-card__value">{reportStats.external.length}</span>
          <span className="muted">
            时区对齐 {reportStats.externalTzOk}/{reportStats.external.length || "—"}
          </span>
        </div>
      </div>

      <ErrorBanner error={error} onRetry={() => void load()} />

      <div className="card">
        <div className="card__header">
          <h3>检测趋势</h3>
        </div>
        <ReportTrendChart reports={reports} profileNames={profileNames} />
      </div>

      {compareProfileId && (
        <div className="card">
          <div className="card__header">
            <h3>报告对比</h3>
            <select
              className="form__input toolbar__select"
              value={compareProfileId}
              onChange={(e) => setCompareProfileId(e.target.value)}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <ReportComparePanel profileId={compareProfileId} reports={reports} />
        </div>
      )}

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
