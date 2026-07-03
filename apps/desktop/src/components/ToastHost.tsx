import { useAppState } from "../state/appState";

const ICON: Record<string, string> = {
  success: "✓",
  error: "✕",
  warning: "!",
  info: "i",
};

/** Renders the stacked toast notifications driven by the global app state. */
export function ToastHost() {
  const { toasts, dismiss } = useAppState();
  if (toasts.length === 0) return null;
  return (
    <div className="toast-host">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast--${toast.kind}`}>
          <span className="toast__icon">{ICON[toast.kind]}</span>
          <span className="toast__message">{toast.message}</span>
          <button
            className="toast__close"
            onClick={() => dismiss(toast.id)}
            aria-label="关闭"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
