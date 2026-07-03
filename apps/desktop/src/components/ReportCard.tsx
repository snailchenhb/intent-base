import type { ReportStatus, ReportSummary } from "../api/types";

interface Props {
  report: ReportSummary;
  onOpen: () => void;
  onDelete: () => void;
}

const STATUS_LABEL: Record<ReportStatus, string> = {
  success: "成功",
  partial: "部分失败",
  failed: "失败",
};

const STATUS_MODIFIER: Record<ReportStatus, string> = {
  success: "badge--online",
  partial: "badge--checking",
  failed: "badge--error",
};

function shortHash(value?: string | null): string {
  if (!value) return "—";
  return value.length <= 16 ? value : `${value.slice(0, 12)}…`;
}

export function ReportCard({ report, onOpen, onDelete }: Props) {
  return (
    <div className="report-card">
      <div className="report-card__head">
        <button className="link report-card__title" onClick={onOpen}>
          {report.suite} · {formatTime(report.createdAt)}
        </button>
        <span className={`badge ${STATUS_MODIFIER[report.status]}`}>
          {STATUS_LABEL[report.status]}
        </span>
      </div>
      <dl className="kv report-card__kv">
        <dt>Canvas</dt>
        <dd className="kv__mono">{shortHash(report.canvasHash)}</dd>
        <dt>Audio</dt>
        <dd className="kv__mono">{shortHash(report.audioHash)}</dd>
        <dt>WebRTC 泄露</dt>
        <dd>
          {report.webrtcLocalIpLeak == null
            ? "—"
            : report.webrtcLocalIpLeak
              ? "是"
              : "否"}
        </dd>
        <dt>错误数</dt>
        <dd>{report.errorCount}</dd>
      </dl>
      <div className="report-card__actions">
        <button className="btn btn--ghost btn--sm" onClick={onOpen}>
          查看
        </button>
        <button className="btn btn--danger btn--sm" onClick={onDelete}>
          删除
        </button>
      </div>
    </div>
  );
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}
