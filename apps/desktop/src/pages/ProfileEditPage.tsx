import { useState, type FormEvent } from "react";
import { updateProfile } from "../api/client";
import { formatError } from "../api/errors";
import { useAppState } from "../state/appState";

interface EditableProfile {
  id: string;
  name: string;
  remark: string;
  tags: string[];
}

interface Props {
  profile: EditableProfile;
  onUpdated: () => void;
  onCancel: () => void;
}

/** Stage 9 basic-info editor (name / remark / tags), rendered as a modal. */
export function ProfileEditPage({ profile, onUpdated, onCancel }: Props) {
  const { notify } = useAppState();
  const [name, setName] = useState(profile.name);
  const [remark, setRemark] = useState(profile.remark);
  const [tagsInput, setTagsInput] = useState(profile.tags.join(", "));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    const tags = tagsInput
      .split(",")
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    try {
      await updateProfile(profile.id, {
        name: name.trim(),
        remark: remark.trim(),
        tags,
      });
      notify({ kind: "success", message: "已保存" });
      onUpdated();
    } catch (err) {
      setSubmitting(false);
      setError(formatError(err));
    }
  };

  return (
    <div className="modal-overlay" onClick={submitting ? undefined : onCancel}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="modal__title">编辑 Profile</h3>
        <form className="form modal__body" onSubmit={submit}>
          <label className="form__field">
            <span className="form__label">名称 *</span>
            <input
              className="form__input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={64}
              autoFocus
            />
          </label>
          <label className="form__field">
            <span className="form__label">备注</span>
            <input
              className="form__input"
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              maxLength={512}
            />
          </label>
          <label className="form__field">
            <span className="form__label">标签</span>
            <input
              className="form__input"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="逗号分隔，如 amazon, us"
            />
          </label>
          {error && <p className="card__error">{error}</p>}
          <div className="modal__actions">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={onCancel}
              disabled={submitting}
            >
              取消
            </button>
            <button
              type="submit"
              className="btn"
              disabled={submitting || !name.trim()}
            >
              {submitting ? "保存中…" : "保存"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
