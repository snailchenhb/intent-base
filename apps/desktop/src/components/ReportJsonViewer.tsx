import { useMemo, useState } from "react";
import { formatError } from "../api/errors";
import { openPath, tauriAvailable } from "../tauri/commands";
import { useAppState } from "../state/appState";

interface Props {
  json: unknown;
  /** Absolute path to the underlying report.json, for "打开文件". */
  filePath?: string;
}

/** P0 JSON viewer: pretty-printed <pre> with copy + open-file. */
export function ReportJsonViewer({ json, filePath }: Props) {
  const { notify } = useAppState();
  const [collapsed, setCollapsed] = useState(true);

  const text = useMemo(() => {
    try {
      return JSON.stringify(json, null, 2);
    } catch {
      return String(json);
    }
  }, [json]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      notify({ kind: "info", message: "已复制 JSON" });
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="json-viewer">
      <div className="json-viewer__toolbar">
        <button
          className="btn btn--ghost btn--sm"
          onClick={() => setCollapsed((v) => !v)}
        >
          {collapsed ? "展开" : "折叠"}
        </button>
        <button className="btn btn--ghost btn--sm" onClick={() => void copy()}>
          复制
        </button>
        {filePath && tauriAvailable() && (
          <button
            className="btn btn--ghost btn--sm"
            onClick={() =>
              void openPath(filePath).catch((e) =>
                notify({ kind: "error", message: formatError(e) })
              )
            }
          >
            打开文件
          </button>
        )}
      </div>
      <pre
        className={`json-viewer__pre${
          collapsed ? " json-viewer__pre--collapsed" : ""
        }`}
      >
        {text}
      </pre>
    </div>
  );
}
