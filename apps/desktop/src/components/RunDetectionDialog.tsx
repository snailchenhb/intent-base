import { useState } from "react";
import { formatError } from "../api/errors";
import type { DetectionSuite } from "../api/types";
import { runDetection, tauriAvailable } from "../tauri/commands";
import { useAppState } from "../state/appState";

interface Props {
  profileId: string;
  profileName: string;
  open: boolean;
  onClose: () => void;
  onDone: (reportId: string) => void;
}

const SUITES: Array<{ value: DetectionSuite; label: string }> = [
  { value: "basic", label: "基础（webdriver / UA / 屏幕）" },
  { value: "canvas-audio-webrtc", label: "Canvas / Audio / WebRTC" },
  { value: "worker-webgl", label: "Worker / WebGL（F-008）" },
  { value: "p1-local", label: "P1 本地探针（Fonts / FJ / CreepJS / WebGL / Botty）" },
  { value: "all", label: "全部" },
];

/** Collect detection options and trigger the Detection Runner via Tauri. */
export function RunDetectionDialog({
  profileId,
  profileName,
  open,
  onClose,
  onDone,
}: Props) {
  const { notify } = useAppState();
  const [suite, setSuite] = useState<DetectionSuite>("all");
  const [urlsInput, setUrlsInput] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const run = async () => {
    if (!tauriAvailable()) {
      setError("TAURI_UNAVAILABLE: 检测需在桌面应用内运行");
      return;
    }
    setRunning(true);
    setError(null);
    const urls = urlsInput
      .split(/[\n,]/)
      .map((u) => u.trim())
      .filter((u) => u.length > 0);
    try {
      const result = await runDetection({ profileId, suite, urls });
      notify({ kind: "success", message: "检测报告已生成" });
      onDone(result.reportId);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={running ? undefined : onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="modal__title">运行检测 · {profileName}</h3>
        <div className="modal__body form">
          <label className="form__field">
            <span className="form__label">检测套件</span>
            <select
              className="form__input"
              value={suite}
              onChange={(e) => setSuite(e.target.value as DetectionSuite)}
              disabled={running}
            >
              {SUITES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="form__field">
            <span className="form__label">额外检测 URL（可选）</span>
            <textarea
              className="form__input"
              value={urlsInput}
              onChange={(e) => setUrlsInput(e.target.value)}
              placeholder="每行一个外部检测站 URL"
              rows={3}
              disabled={running}
            />
          </label>
          {error && <p className="card__error">{error}</p>}
          <p className="muted">
            检测会启动该 Profile 的浏览器、运行检测页并生成报告。完成后将停止浏览器。
          </p>
        </div>
        <div className="modal__actions">
          <button
            className="btn btn--ghost"
            onClick={onClose}
            disabled={running}
          >
            取消
          </button>
          <button className="btn" onClick={() => void run()} disabled={running}>
            {running ? "检测中…" : "开始检测"}
          </button>
        </div>
      </div>
    </div>
  );
}
