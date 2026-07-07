import { useEffect, useState } from "react";
import { saveProfileTemplate } from "../api/client";
import { formatError } from "../api/errors";
import { useAppState } from "../state/appState";

interface Props {
  profileId: string;
  profileName: string;
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export function SaveTemplateDialog({
  profileId,
  profileName,
  open,
  onClose,
  onSaved,
}: Props) {
  const { notify } = useAppState();
  const [id, setId] = useState("");
  const [name, setName] = useState(profileName);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(profileName);
      setId("");
      setDescription("");
      setError(null);
    }
  }, [open, profileName]);

  if (!open) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await saveProfileTemplate({
        profileId,
        id: id.trim() || undefined,
        name: name.trim() || undefined,
        description: description.trim() || undefined,
      });
      notify({
        kind: "success",
        message: `已保存模板 · ${result.template.name}`,
      });
      onSaved?.();
      onClose();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 className="modal__title">另存为模板</h3>
        <p className="muted">
          保存 persona 与代理配置（不含 user_data / Cookie）。
        </p>
        <label className="form__field">
          <span className="form__label">模板 ID</span>
          <input
            className="form__input"
            value={id}
            onChange={(e) => setId(e.target.value)}
            placeholder="留空则根据名称自动生成"
          />
        </label>
        <label className="form__field">
          <span className="form__label">名称</span>
          <input
            className="form__input"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="form__field">
          <span className="form__label">描述</span>
          <input
            className="form__input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="可选"
          />
        </label>
        {error && <p className="form__error">{error}</p>}
        <div className="modal__actions">
          <button className="btn btn--ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="btn" onClick={() => void submit()} disabled={busy}>
            {busy ? "保存中…" : "保存模板"}
          </button>
        </div>
      </div>
    </div>
  );
}
