import { splitErrorCode } from "../api/errors";

interface Props {
  error: string | null;
  onRetry?: () => void;
}

/** Inline error banner that surfaces a stable error code plus message. */
export function ErrorBanner({ error, onRetry }: Props) {
  if (!error) return null;
  const { code, message } = splitErrorCode(error);
  return (
    <div className="error-banner" role="alert">
      <div className="error-banner__body">
        {code && <span className="error-banner__code">{code}</span>}
        <span className="error-banner__message">{message}</span>
      </div>
      {onRetry && (
        <button className="btn btn--ghost btn--sm" onClick={onRetry}>
          重试
        </button>
      )}
    </div>
  );
}
