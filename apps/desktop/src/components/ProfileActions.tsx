import { useState } from "react";
import { deleteProfile, launchProfile, stopProfile, ApiError } from "../api/client";
import { formatError } from "../api/errors";
import type { ProfileStatus, ProfileSummary } from "../api/types";
import type { Navigate } from "../navigation";
import { useAppState } from "../state/appState";
import { ConfirmDialog } from "./ConfirmDialog";
import { RunDetectionDialog } from "./RunDetectionDialog";

interface Props {
  profile: ProfileSummary;
  /** Live status override from runtime polling, when available. */
  status?: ProfileStatus;
  onChanged: () => void | Promise<void>;
  navigate: Navigate;
  /** Render the detail-navigation button. Hidden when already on detail. */
  showDetail?: boolean;
}

export function ProfileActions({
  profile,
  status,
  onChanged,
  navigate,
  showDetail = true,
}: Props) {
  const { notify } = useAppState();
  const [busy, setBusy] = useState<null | "launch" | "stop" | "delete">(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [detectOpen, setDetectOpen] = useState(false);

  const effectiveStatus = status ?? profile.status;
  const idle =
    effectiveStatus === "stopped" || effectiveStatus === "failed";
  const transitioning =
    effectiveStatus === "starting" || effectiveStatus === "stopping";

  const onLaunch = async (acknowledgeGeo = false) => {
    setBusy("launch");
    try {
      const res = await launchProfile(profile.id, {
        acknowledgeGeoWarnings: acknowledgeGeo,
      });
      notify({ kind: "success", message: `Profile 已启动 · ${profile.name}` });
      const tzWarn = res.warnings?.find(
        (w) => w.code === "TIMEZONE_PROXY_COUNTRY_MISMATCH"
      );
      if (tzWarn) {
        notify({
          kind: "warning",
          message: `时区与代理不一致 · ${tzWarn.message}`,
        });
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "GEO_TIMEZONE_MISMATCH" && !acknowledgeGeo) {
        const ok = window.confirm(
          `${err.message}\n\n仍要启动？BrowserScan 可能 -10%。`
        );
        if (ok) {
          setBusy(null);
          await onLaunch(true);
          return;
        }
      } else {
        notify({ kind: "error", message: formatError(err) });
      }
    } finally {
      setBusy(null);
      await onChanged();
    }
  };

  const onStop = async () => {
    setBusy("stop");
    try {
      await stopProfile(profile.id);
      notify({ kind: "success", message: `Profile 已停止 · ${profile.name}` });
    } catch (err) {
      notify({ kind: "error", message: formatError(err) });
    } finally {
      setBusy(null);
      await onChanged();
    }
  };

  const onDelete = async () => {
    setBusy("delete");
    try {
      await deleteProfile(profile.id);
      notify({ kind: "success", message: `已删除 · ${profile.name}` });
      setConfirmDelete(false);
      await onChanged();
    } catch (err) {
      notify({ kind: "error", message: formatError(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="profile-actions">
      {effectiveStatus === "running" ? (
        <button
          className="btn btn--ghost btn--sm"
          onClick={() => void onStop()}
          disabled={busy !== null}
        >
          {busy === "stop" ? "停止中…" : "停止"}
        </button>
      ) : (
        <button
          className="btn btn--sm"
          onClick={() => void onLaunch()}
          disabled={busy !== null || transitioning}
        >
          {busy === "launch" || transitioning ? "启动中…" : "启动"}
        </button>
      )}

      <button
        className="btn btn--ghost btn--sm"
        onClick={() => setDetectOpen(true)}
      >
        检测
      </button>

      {showDetail && (
        <button
          className="btn btn--ghost btn--sm"
          onClick={() => navigate({ name: "profile", profileId: profile.id })}
        >
          详情
        </button>
      )}

      <button
        className="btn btn--danger btn--sm"
        onClick={() => setConfirmDelete(true)}
        disabled={busy !== null || !idle}
        title={idle ? undefined : "运行中的 Profile 不能删除"}
      >
        删除
      </button>

      <ConfirmDialog
        open={confirmDelete}
        title={`删除 Profile「${profile.name}」？`}
        body={
          <p className="muted">
            该操作会删除其数据目录、persona 与报告，且不可恢复。
          </p>
        }
        confirmLabel="删除"
        danger
        busy={busy === "delete"}
        onConfirm={() => void onDelete()}
        onCancel={() => setConfirmDelete(false)}
      />

      <RunDetectionDialog
        profileId={profile.id}
        profileName={profile.name}
        open={detectOpen}
        onClose={() => setDetectOpen(false)}
        onDone={(reportId) => {
          setDetectOpen(false);
          navigate({ name: "report", profileId: profile.id, reportId });
        }}
      />
    </div>
  );
}
