import type { ReportIndexEntry } from "../api/types";

interface Props {
  reports: ReportIndexEntry[];
  profileNames: Record<string, string>;
}

export function ReportTrendChart({ reports, profileNames }: Props) {
  const byProfile = new Map<string, ReportIndexEntry[]>();
  for (const r of reports) {
    const list = byProfile.get(r.profileId) ?? [];
    list.push(r);
    byProfile.set(r.profileId, list);
  }

  const rows = Array.from(byProfile.entries()).slice(0, 8);

  return (
    <div className="trend-chart">
      {rows.length === 0 && (
        <p className="muted">暂无检测记录。运行 detection 后将显示趋势。</p>
      )}
      {rows.map(([profileId, runs]) => {
        const sorted = [...runs].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt)
        );
        const maxErr = Math.max(1, ...sorted.map((r) => r.errorCount));
        return (
          <div key={profileId} className="trend-chart__row">
            <div className="trend-chart__label">
              {profileNames[profileId] ?? profileId}
            </div>
            <div className="trend-chart__bars">
              {sorted.slice(-12).map((r) => (
                <span
                  key={r.id}
                  className={`trend-chart__bar trend-chart__bar--${r.status}`}
                  style={{ height: `${Math.max(8, (r.errorCount / maxErr) * 48 + 8)}px` }}
                  title={`${r.suite}${r.preset ? ` · ${r.preset}` : ""} · ${r.createdAt} · errors=${r.errorCount}${r.timezoneAligned != null ? ` · tz=${r.timezoneAligned ? "ok" : "mismatch"}` : ""}`}
                />
              ))}
            </div>
            <div className="trend-chart__meta muted">
              最近 {sorted.length} 次 ·{" "}
              {sorted[sorted.length - 1]?.targetOk ?? 0}/
              {sorted[sorted.length - 1]?.targetTotal ?? 0} ok
            </div>
          </div>
        );
      })}
    </div>
  );
}
