import type { ProxyCheckResult } from "../api/types";

interface Props {
  result: ProxyCheckResult;
}

const STATUS_LABEL: Record<ProxyCheckResult["status"], string> = {
  untested: "未检测",
  success: "可用",
  failed: "失败",
};

const STATUS_MODIFIER: Record<ProxyCheckResult["status"], string> = {
  untested: "badge--offline",
  success: "badge--online",
  failed: "badge--error",
};

/**
 * Stage 3 proxy connectivity result. Shows exit IP / geo / latency on success
 * and a stable error code on failure.
 */
export function ProxyCheckResultCard({ result }: Props) {
  const geoParts = result.geo
    ? [result.geo.city, result.geo.region, result.geo.country].filter(Boolean)
    : [];

  return (
    <div className="proxy-check">
      <div className="proxy-check__head">
        <span className={`badge ${STATUS_MODIFIER[result.status]}`}>
          {STATUS_LABEL[result.status]}
        </span>
        {typeof result.latencyMs === "number" && (
          <span className="muted">{result.latencyMs} ms</span>
        )}
        <span className="muted proxy-check__time">
          {formatTime(result.checkedAt)}
        </span>
      </div>

      {result.status === "success" && (
        <dl className="kv">
          <dt>出口 IP</dt>
          <dd className="kv__mono">{result.exitIp ?? "—"}</dd>
          {geoParts.length > 0 && (
            <>
              <dt>地区</dt>
              <dd>{geoParts.join(" · ")}</dd>
            </>
          )}
          {result.geo?.asn && (
            <>
              <dt>ASN</dt>
              <dd className="kv__mono">{result.geo.asn}</dd>
            </>
          )}
        </dl>
      )}

      {result.status === "failed" && (
        <p className="card__error">
          {result.errorCode ?? "UNKNOWN"}
          {result.errorMessage ? `: ${result.errorMessage}` : ""}
        </p>
      )}
    </div>
  );
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}
