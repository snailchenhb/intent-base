import { apiEndpoint } from "../api/client";
import { useAppState, type ServiceConnState } from "../state/appState";

const STATUS_LABEL: Record<ServiceConnState, string> = {
  checking: "检测中…",
  online: "在线",
  offline: "离线",
  error: "错误",
};

const STATUS_MODIFIER: Record<ServiceConnState, string> = {
  checking: "badge--checking",
  online: "badge--online",
  offline: "badge--offline",
  error: "badge--error",
};

interface Props {
  title: string;
  subtitle?: string;
}

export function TopBar({ title, subtitle }: Props) {
  const { service, refreshService } = useAppState();
  return (
    <header className="topbar">
      <div className="topbar__heading">
        <h1 className="topbar__title">{title}</h1>
        {subtitle && <span className="topbar__subtitle">{subtitle}</span>}
      </div>
      <div className="topbar__service">
        <span
          className="topbar__endpoint kv__mono"
          title={apiEndpoint()}
        >
          {apiEndpoint()}
        </span>
        <span className={`badge ${STATUS_MODIFIER[service.state]}`}>
          Service · {STATUS_LABEL[service.state]}
        </span>
        <button
          className="btn btn--ghost btn--sm"
          onClick={() => void refreshService()}
          disabled={service.state === "checking"}
        >
          刷新
        </button>
      </div>
    </header>
  );
}
