import { useCallback, useEffect, useState } from "react";
import { ApiError, getPersonaPreview, regeneratePersona } from "../api/client";
import type {
  PersonaConsistencyWarning,
  PersonaPreviewResponse,
  PersonaV1,
  ProfileStatus,
} from "../api/types";

interface Props {
  profileId: string;
  profileStatus: ProfileStatus;
  onClose: () => void;
}

type LoadState = "loading" | "loaded" | "error";

const WEBRTC_LABEL: Record<PersonaV1["webrtcPolicy"], string> = {
  disable_non_proxied_udp: "禁用非代理 UDP",
  default_public_interface_only: "仅默认公共接口",
};

/**
 * Stage 4 persona viewer. Personas are derived deterministically from the
 * Profile seed and never hand-edited; this card only displays the generated
 * persona and offers a seed-stable regenerate.
 */
export function PersonaSummaryCard({ profileId, profileStatus, onClose }: Props) {
  const [state, setState] = useState<LoadState>("loading");
  const [preview, setPreview] = useState<PersonaPreviewResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canRegenerate = profileStatus === "stopped" || profileStatus === "failed";
  const persona = preview?.persona ?? null;
  const warnings = preview?.warnings ?? [];

  const load = useCallback(async () => {
    setState("loading");
    setErrorMessage(null);
    try {
      const result = await getPersonaPreview(profileId);
      setPreview(result);
      setState("loaded");
    } catch (err) {
      setState("error");
      reportError(err, setErrorMessage);
    }
  }, [profileId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRegenerate = useCallback(async () => {
    setBusy(true);
    setErrorMessage(null);
    try {
      const result = await regeneratePersona(profileId);
      setPreview((prev) =>
        prev
          ? { ...prev, persona: result, timezoneAligned: prev.timezoneAligned }
          : null,
      );
      await load();
    } catch (err) {
      reportError(err, setErrorMessage);
    } finally {
      setBusy(false);
    }
  }, [profileId, load]);

  return (
    <div className="persona-card">
      <div className="persona-card__head">
        <span className="persona-card__title">指纹 Persona</span>
        <button className="btn btn--ghost" onClick={onClose}>
          收起
        </button>
      </div>

      {state === "loading" && <p className="muted">加载中…</p>}

      {state === "error" && <p className="card__error">{errorMessage}</p>}

      {state === "loaded" && persona && (
        <>
          {errorMessage && <p className="card__error">{errorMessage}</p>}
          {warnings.length > 0 && (
            <ul className="persona-card__warnings">
              {warnings.map((w) => (
                <WarningBadge key={w.code} warning={w} />
              ))}
            </ul>
          )}
          {!preview?.timezoneAligned && preview?.suggestedTimezoneId && (
            <p className="muted">
              建议时区：{preview.suggestedTimezoneId}
              {preview.proxyGeo?.country ? ` (${preview.proxyGeo.country})` : ""}
            </p>
          )}
          <dl className="kv">
            <dt>User-Agent</dt>
            <dd className="kv__mono persona-card__ua">{persona.ua}</dd>

            <dt>语言</dt>
            <dd>{persona.languages.join(", ")}</dd>

            <dt>Accept-Language</dt>
            <dd className="kv__mono">{persona.acceptLanguage}</dd>

            <dt>时区</dt>
            <dd>{persona.timezoneId}</dd>

            <dt>屏幕</dt>
            <dd>
              {persona.screen.width}×{persona.screen.height} @{" "}
              {persona.screen.deviceScaleFactor}x
            </dd>

            <dt>CPU 核心</dt>
            <dd>{persona.hardwareConcurrency}</dd>

            <dt>内存 (GB)</dt>
            <dd>{persona.deviceMemory}</dd>

            <dt>WebRTC</dt>
            <dd>{WEBRTC_LABEL[persona.webrtcPolicy]}</dd>
          </dl>

          <div className="persona-card__actions">
            <button
              className="btn"
              onClick={() => void onRegenerate()}
              disabled={busy || !canRegenerate}
              title={
                canRegenerate ? undefined : "运行中的 Profile 不能重建 persona"
              }
            >
              {busy ? "重建中…" : "重建 Persona"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function WarningBadge({ warning }: { warning: PersonaConsistencyWarning }) {
  const isTz =
    warning.code === "TIMEZONE_PROXY_COUNTRY_MISMATCH" ||
    warning.code === "MISSING_PROXY_GEO";
  return (
    <li className={`persona-card__warning ${isTz ? "persona-card__warning--tz" : ""}`}>
      {warning.message}
    </li>
  );
}

function reportError(err: unknown, set: (message: string) => void) {
  if (err instanceof ApiError) {
    set(`${err.code}: ${err.message}`);
  } else {
    set(err instanceof Error ? err.message : String(err));
  }
}
