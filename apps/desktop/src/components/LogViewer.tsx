import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatError } from "../api/errors";
import { readLog, revealPath, tauriAvailable } from "../tauri/commands";
import { useAppState } from "../state/appState";
import { LoadingBlock } from "./LoadingBlock";

interface Props {
  path: string;
  tailBytes?: number;
}

const AUTO_REFRESH_MS = 3000;

/** Tail viewer for a single log file: monospace, search, wrap + auto-refresh. */
export function LogViewer({ path, tailBytes }: Props) {
  const { notify } = useAppState();
  const [content, setContent] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wrap, setWrap] = useState(false);
  const [auto, setAuto] = useState(false);
  const [search, setSearch] = useState("");
  const preRef = useRef<HTMLPreElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await readLog(path, tailBytes);
      setContent(res.content);
      setTruncated(res.truncated);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, [path, tailBytes]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    if (!auto) return;
    const id = window.setInterval(() => void load(), AUTO_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [auto, load]);

  const lines = useMemo(() => {
    const all = content.split("\n");
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((l) => l.toLowerCase().includes(q));
  }, [content, search]);

  const copyVisible = async () => {
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      notify({ kind: "info", message: "已复制可见内容" });
    } catch {
      /* ignore */
    }
  };

  if (loading) return <LoadingBlock label="读取日志…" />;

  return (
    <div className="log-viewer">
      <div className="log-viewer__toolbar">
        <input
          className="form__input log-viewer__search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="过滤行…"
        />
        <label className="form__inline-check">
          <input
            type="checkbox"
            checked={wrap}
            onChange={(e) => setWrap(e.target.checked)}
          />
          自动换行
        </label>
        <label className="form__inline-check">
          <input
            type="checkbox"
            checked={auto}
            onChange={(e) => setAuto(e.target.checked)}
          />
          自动刷新
        </label>
        <div className="toolbar__spacer" />
        <button className="btn btn--ghost btn--sm" onClick={() => void load()}>
          刷新
        </button>
        <button className="btn btn--ghost btn--sm" onClick={() => void copyVisible()}>
          复制
        </button>
        {tauriAvailable() && (
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => void revealPath(path).catch((e) => notify({ kind: "error", message: formatError(e) }))}
          >
            定位文件
          </button>
        )}
      </div>
      {error && <p className="card__error">{error}</p>}
      {truncated && (
        <p className="muted log-viewer__note">仅显示文件末尾部分内容（已截断）。</p>
      )}
      <pre
        ref={preRef}
        className={`log-viewer__pre${wrap ? " log-viewer__pre--wrap" : ""}`}
      >
        {lines.join("\n") || "（空）"}
      </pre>
    </div>
  );
}
