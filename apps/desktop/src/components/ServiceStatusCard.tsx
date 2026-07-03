import { useCallback, useEffect, useState } from "react";
import { apiEndpoint, ApiError, getHealth } from "../api/client";
import type { HealthResponse } from "../api/types";

type Status = "checking" | "online" | "offline" | "error";

const STATUS_LABEL: Record<Status, string> = {
  checking: "检测中…",
  online: "在线",
  offline: "离线",
  error: "错误",
};

export function ServiceStatusCard() {
  const [status, setStatus] = useState<Status>("checking");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const check = useCallback(async () => {
    setStatus("checking");
    setErrorMessage(null);
    try {
      const result = await getHealth();
      setHealth(result);
      setStatus(result.ok ? "online" : "error");
    } catch (err) {
      setHealth(null);
      if (err instanceof ApiError) {
        setStatus("error");
        setErrorMessage(`${err.code}: ${err.message}`);
      } else {
        // fetch throws TypeError when the service is unreachable.
        setStatus("offline");
        setErrorMessage(err instanceof Error ? err.message : String(err));
      }
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  return (
    <section className="card">
      <header className="card__header">
        <h2>Profile Service</h2>
        <span className={`badge badge--${status}`}>{STATUS_LABEL[status]}</span>
      </header>

      <dl className="kv">
        <dt>Service</dt>
        <dd>{health?.service ?? "—"}</dd>
        <dt>Version</dt>
        <dd>{health?.version ?? "—"}</dd>
        <dt>Endpoint</dt>
        <dd className="kv__mono">{apiEndpoint()}</dd>
      </dl>

      {errorMessage && <p className="card__error">{errorMessage}</p>}

      <button className="btn" onClick={() => void check()} disabled={status === "checking"}>
        重新检测
      </button>
    </section>
  );
}
