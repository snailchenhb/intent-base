import { useEffect, useState } from "react";
import { compareReportsHttp } from "../api/client";
import { formatError } from "../api/errors";
import type { ReportCompareResponse, ReportIndexEntry } from "../api/types";
import { ReportDiffSummary } from "./ReportDiffSummary";

interface Props {
  profileId: string;
  reports: ReportIndexEntry[];
}

export function ReportComparePanel({ profileId, reports }: Props) {
  const profileRuns = reports.filter((r) => r.profileId === profileId);
  const [runA, setRunA] = useState(profileRuns[1]?.id ?? "");
  const [runB, setRunB] = useState(profileRuns[0]?.id ?? "");
  const [diff, setDiff] = useState<ReportCompareResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (profileRuns.length >= 2 && !runA) {
      setRunA(profileRuns[1].id);
      setRunB(profileRuns[0].id);
    }
  }, [profileRuns, runA]);

  const loadDiff = async () => {
    if (!runA || !runB || runA === runB) return;
    setLoading(true);
    setError(null);
    try {
      const result = await compareReportsHttp(profileId, runA, runB);
      setDiff(result);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  };

  if (profileRuns.length < 2) {
    return (
      <p className="muted">该 Profile 至少需要 2 次检测记录才能对比。</p>
    );
  }

  return (
    <div className="compare-panel">
      <div className="compare-panel__pickers">
        <label>
          基线
          <select
            className="form__input"
            value={runA}
            onChange={(e) => setRunA(e.target.value)}
          >
            {profileRuns.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} ({r.suite})
              </option>
            ))}
          </select>
        </label>
        <label>
          当前
          <select
            className="form__input"
            value={runB}
            onChange={(e) => setRunB(e.target.value)}
          >
            {profileRuns.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} ({r.suite})
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn--ghost" onClick={() => void loadDiff()}>
          {loading ? "对比中…" : "对比"}
        </button>
      </div>
      {error && <p className="form__error">{error}</p>}
      {diff && (
        <ReportDiffSummary
          diff={{
            changed: diff.changed,
            changes: diff.changes,
          }}
        />
      )}
    </div>
  );
}
