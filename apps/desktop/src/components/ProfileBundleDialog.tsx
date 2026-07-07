import { useState } from "react";
import {
  exportProfiles,
  previewImportProfiles,
  importProfiles,
} from "../api/client";
import { formatError } from "../api/errors";
import type {
  ImportConflictStrategy,
  ImportPreviewResponse,
  ProfileBundleV1,
  ProfileSummary,
} from "../api/types";
import { useAppState } from "../state/appState";

interface Props {
  profiles: ProfileSummary[];
  onClose: () => void;
  onDone: () => void;
}

export function ProfileExportDialog({ profiles, onClose, onDone }: Props) {
  const { notify } = useAppState();
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(profiles.map((p) => p.id))
  );
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExport = async () => {
    setExporting(true);
    setError(null);
    try {
      const ids = Array.from(selected);
      const bundle = await exportProfiles(ids.length > 0 ? ids : undefined);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `intent-base-profiles-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify({ kind: "success", message: `已导出 ${bundle.profiles.length} 个 Profile` });
      onDone();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
        <h2>导出 Profile</h2>
        <p className="muted">
          导出 persona 与代理配置（不含 Cookie / user_data）。导入后若缺 proxy
          密码需重新填写。
        </p>
        <div className="export-list">
          {profiles.map((p) => (
            <label key={p.id} className="export-list__item">
              <input
                type="checkbox"
                checked={selected.has(p.id)}
                onChange={() => toggle(p.id)}
              />
              <span>{p.name}</span>
              <span className="muted kv__mono">{p.id}</span>
            </label>
          ))}
        </div>
        {error && <p className="form__error">{error}</p>}
        <div className="modal__actions">
          <button className="btn btn--ghost" onClick={onClose}>
            取消
          </button>
          <button
            className="btn"
            disabled={exporting || selected.size === 0}
            onClick={() => void handleExport()}
          >
            {exporting ? "导出中…" : `导出 ${selected.size} 个`}
          </button>
        </div>
      </div>
    </div>
  );
}

interface ImportProps {
  onClose: () => void;
  onDone: () => void;
}

export function ProfileImportPage({ onClose, onDone }: ImportProps) {
  const { notify } = useAppState();
  const [bundle, setBundle] = useState<ProfileBundleV1 | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [strategy, setStrategy] = useState<ImportConflictStrategy>("rename");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (file: File) => {
    setError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ProfileBundleV1;
      setBundle(parsed);
      const p = await previewImportProfiles(parsed);
      setPreview(p);
    } catch (err) {
      setError(formatError(err));
      setBundle(null);
      setPreview(null);
    }
  };

  const handleImport = async () => {
    if (!bundle) return;
    setLoading(true);
    setError(null);
    try {
      const result = await importProfiles(bundle, strategy);
      notify({
        kind: "success",
        message: `导入完成：新建 ${result.created.length}，跳过 ${result.skipped.length}`,
      });
      onDone();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
        <h2>导入 Profile</h2>
        <input
          type="file"
          accept="application/json,.json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onFile(f);
          }}
        />
        {preview && (
          <div className="card card--flat">
            <p>
              将创建 <strong>{preview.toCreate}</strong> · 跳过{" "}
              {preview.toSkip} · 替换 {preview.toReplace}
            </p>
            {preview.conflicts.length > 0 && (
              <p className="muted">
                冲突 {preview.conflicts.length} 个（当前策略：{strategy}）
              </p>
            )}
            <label className="form__label">
              冲突策略
              <select
                className="form__input"
                value={strategy}
                onChange={(e) =>
                  setStrategy(e.target.value as ImportConflictStrategy)
                }
              >
                <option value="rename">rename（新 ID）</option>
                <option value="skip">skip</option>
                <option value="replace">replace（覆盖）</option>
              </select>
            </label>
          </div>
        )}
        {error && <p className="form__error">{error}</p>}
        <div className="modal__actions">
          <button className="btn btn--ghost" onClick={onClose}>
            取消
          </button>
          <button
            className="btn"
            disabled={!bundle || loading}
            onClick={() => void handleImport()}
          >
            {loading ? "导入中…" : "确认导入"}
          </button>
        </div>
      </div>
    </div>
  );
}
