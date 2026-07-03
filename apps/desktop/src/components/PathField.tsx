import { useState } from "react";
import { formatError } from "../api/errors";
import { openPath, revealPath, tauriAvailable } from "../tauri/commands";
import { useAppState } from "../state/appState";

interface Props {
  label: string;
  path: string;
  /** When true, "打开" reveals the parent folder (for files) instead of opening. */
  reveal?: boolean;
}

/**
 * A labelled, copyable local path with open / reveal actions routed through the
 * Tauri command layer (which enforces the data-dir prefix allow-list).
 */
export function PathField({ label, path, reveal }: Props) {
  const { notify } = useAppState();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(path);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable; ignore.
    }
  };

  const open = async () => {
    try {
      if (reveal) {
        await revealPath(path);
      } else {
        await openPath(path);
      }
    } catch (err) {
      notify({ kind: "error", message: formatError(err) });
    }
  };

  return (
    <div className="path-field">
      <span className="path-field__label">{label}</span>
      <span className="path-field__value kv__mono" title={path}>
        {path}
      </span>
      <div className="path-field__actions">
        <button className="btn btn--ghost btn--sm" onClick={() => void copy()}>
          {copied ? "已复制" : "复制"}
        </button>
        {tauriAvailable() && (
          <button className="btn btn--ghost btn--sm" onClick={() => void open()}>
            {reveal ? "定位" : "打开"}
          </button>
        )}
      </div>
    </div>
  );
}
