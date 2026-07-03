import { useCallback, useEffect, useState } from "react";
import { formatError } from "../api/errors";
import type { ReportDetail, ReportStatus } from "../api/types";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingBlock } from "../components/LoadingBlock";
import { ReportDiffSummary } from "../components/ReportDiffSummary";
import { ReportJsonViewer } from "../components/ReportJsonViewer";
import { ScreenshotGallery } from "../components/ScreenshotGallery";
import { PathField } from "../components/PathField";
import { readReport } from "../tauri/commands";
import type { Navigate } from "../navigation";

interface Props {
  profileId: string;
  reportId: string;
  navigate: Navigate;
}

const STATUS_LABEL: Record<ReportStatus, string> = {
  success: "成功",
  partial: "部分失败",
  failed: "失败",
};

export function ReportDetailPage({ profileId, reportId, navigate }: Props) {
  const [detail, setDetail] = useState<ReportDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setDetail(await readReport(profileId, reportId));
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, [profileId, reportId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <LoadingBlock label="加载报告…" />;
  if (error && !detail)
    return <ErrorBanner error={error} onRetry={() => void load()} />;
  if (!detail) return null;

  const { summary } = detail;

  return (
    <section className="page">
      <div className="detail__header">
        <button
          className="link"
          onClick={() => navigate({ name: "reports", profileId })}
        >
          ← 返回报告列表
        </button>
        <div className="detail__title-row">
          <h2 className="detail__title">{summary.suite}</h2>
          <span className="muted">{formatTime(summary.createdAt)}</span>
        </div>
      </div>

      <div className="card">
        <div className="card__header">
          <h3>摘要</h3>
        </div>
        <dl className="kv">
          <dt>Profile</dt>
          <dd className="kv__mono">{summary.profileId}</dd>
          <dt>Run ID</dt>
          <dd className="kv__mono">{summary.id}</dd>
          <dt>状态</dt>
          <dd>{STATUS_LABEL[summary.status]}</dd>
          <dt>错误数</dt>
          <dd>{summary.errorCount}</dd>
          <dt>Canvas</dt>
          <dd className="kv__mono">{summary.canvasHash ?? "—"}</dd>
          <dt>Audio</dt>
          <dd className="kv__mono">{summary.audioHash ?? "—"}</dd>
          <dt>WebRTC 泄露</dt>
          <dd>
            {summary.webrtcLocalIpLeak == null
              ? "—"
              : summary.webrtcLocalIpLeak
                ? "是"
                : "否"}
          </dd>
        </dl>
        <PathField label="报告目录" path={summary.path} />
      </div>

      <div className="card">
        <div className="card__header">
          <h3>截图</h3>
        </div>
        <ScreenshotGallery screenshots={detail.screenshots} />
      </div>

      <div className="card">
        <div className="card__header">
          <h3>Diff 摘要</h3>
        </div>
        <ReportDiffSummary diff={detail.diff} />
      </div>

      <div className="card">
        <div className="card__header">
          <h3>原始 JSON</h3>
        </div>
        <ReportJsonViewer
          json={detail.reportJson}
          filePath={joinReportPath(summary.path)}
        />
        {detail.htmlFiles.length > 0 && (
          <>
            <h4 className="card__subhead">HTML 抓取</h4>
            <div className="path-list">
              {detail.htmlFiles.map((h) => (
                <PathField key={h} label={baseName(h)} path={h} reveal />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function joinReportPath(dir: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  return `${dir}${sep}report.json`;
}

function baseName(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}
