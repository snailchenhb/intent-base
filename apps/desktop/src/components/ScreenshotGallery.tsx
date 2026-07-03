import { formatError } from "../api/errors";
import { openPath, tauriAvailable } from "../tauri/commands";
import { useAppState } from "../state/appState";
import { EmptyState } from "./EmptyState";

interface Props {
  screenshots: string[];
}

function baseName(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

/**
 * Lists captured screenshots. Each opens in the system image viewer via the
 * Tauri path command (which enforces the data-dir allow-list). Inline preview
 * is deferred to P1 to avoid broad asset-protocol scopes.
 */
export function ScreenshotGallery({ screenshots }: Props) {
  const { notify } = useAppState();

  if (screenshots.length === 0) {
    return <EmptyState title="无截图" />;
  }

  const open = (path: string) =>
    void openPath(path).catch((e) =>
      notify({ kind: "error", message: formatError(e) })
    );

  return (
    <div className="screenshot-gallery">
      {screenshots.map((path) => (
        <div key={path} className="screenshot-gallery__item">
          <div className="screenshot-gallery__thumb" aria-hidden>
            🖼
          </div>
          <span className="screenshot-gallery__name kv__mono" title={path}>
            {baseName(path)}
          </span>
          {tauriAvailable() && (
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => open(path)}
            >
              打开
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
