import { useCallback, useEffect, useState } from "react";
import { createProfile, getHealth } from "../api/client";
import { formatError } from "../api/errors";
import type { DesktopSettings } from "../api/types";
import {
  ensureProfileService,
  getDesktopSettings,
  saveDesktopSettings,
  tauriAvailable,
} from "../tauri/commands";
import { useAppState } from "../state/appState";
import type { Navigate } from "../navigation";

export const ONBOARDING_STORAGE_KEY = "intent-base.onboardingComplete";

interface Props {
  navigate: Navigate;
  onComplete: () => void;
}

type Step = "welcome" | "service" | "paths" | "profile" | "done";

export function isOnboardingComplete(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markOnboardingComplete(): void {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function OnboardingPage({ navigate, onComplete }: Props) {
  const { notify, refreshService } = useAppState();
  const [step, setStep] = useState<Step>("welcome");
  const [settings, setSettings] = useState<DesktopSettings | null>(null);
  const [serviceOk, setServiceOk] = useState<boolean | null>(null);
  const [profileName, setProfileName] = useState("Demo Profile");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    if (!tauriAvailable()) return;
    try {
      setSettings(await getDesktopSettings());
    } catch {
      /* optional in browser dev */
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const checkService = async () => {
    setBusy(true);
    setError(null);
    try {
      if (tauriAvailable()) {
        await ensureProfileService();
      }
      const health = await getHealth();
      setServiceOk(health.ok);
      await refreshService();
      if (health.ok) setStep("paths");
      else setError("Profile Service 未就绪，请检查安装或设置中的服务路径。");
    } catch (err) {
      setServiceOk(false);
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const savePaths = async () => {
    if (!settings || !tauriAvailable()) {
      setStep("profile");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setSettings(await saveDesktopSettings(settings));
      setStep("profile");
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const createDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      await createProfile({
        name: profileName.trim() || "Demo Profile",
        tags: ["demo"],
      });
      notify({ kind: "success", message: "Demo Profile 已创建" });
      setStep("done");
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    markOnboardingComplete();
    onComplete();
    navigate({ name: "dashboard" });
  };

  const skip = () => {
    markOnboardingComplete();
    onComplete();
  };

  return (
    <section className="page onboarding">
      <div className="card onboarding__card">
        <h2>欢迎使用 intent-base</h2>
        <p className="muted">
          首次启动向导：确认服务、Chromium 路径，并可选创建 Demo Profile。
        </p>

        {step === "welcome" && (
          <div className="onboarding__step">
            <p>本向导可在设置中随时跳过；完成后不再自动显示。</p>
            <div className="modal__actions">
              <button className="btn btn--ghost" onClick={skip}>
                跳过
              </button>
              <button className="btn" onClick={() => setStep("service")}>
                开始
              </button>
            </div>
          </div>
        )}

        {step === "service" && (
          <div className="onboarding__step">
            <p>检测 Profile Service 是否在本地运行（默认 127.0.0.1:17390）。</p>
            {serviceOk != null && (
              <p className={serviceOk ? "onboarding__ok" : "form__error"}>
                {serviceOk ? "服务在线" : "服务离线"}
              </p>
            )}
            {error && <p className="form__error">{error}</p>}
            <div className="modal__actions">
              <button className="btn btn--ghost" onClick={skip}>
                跳过
              </button>
              <button className="btn" disabled={busy} onClick={() => void checkService()}>
                {busy ? "检测中…" : "检测服务"}
              </button>
            </div>
          </div>
        )}

        {step === "paths" && settings && (
          <div className="onboarding__step">
            <label className="form__label">
              Chromium 路径（chrome.exe）
              <input
                className="form__input"
                value={settings.chromiumPath ?? ""}
                onChange={(e) =>
                  setSettings({ ...settings, chromiumPath: e.target.value || null })
                }
                placeholder="C:\\Program Files\\intent-base\\chromium\\chrome.exe"
              />
            </label>
            <label className="form__label">
              数据目录
              <input
                className="form__input"
                value={settings.dataDir}
                onChange={(e) => setSettings({ ...settings, dataDir: e.target.value })}
              />
            </label>
            {error && <p className="form__error">{error}</p>}
            <div className="modal__actions">
              <button className="btn btn--ghost" onClick={() => setStep("profile")}>
                稍后配置
              </button>
              <button className="btn" disabled={busy} onClick={() => void savePaths()}>
                {busy ? "保存中…" : "保存并继续"}
              </button>
            </div>
          </div>
        )}

        {step === "paths" && !settings && (
          <div className="onboarding__step">
            <p className="muted">浏览器预览模式：跳过本地路径配置。</p>
            <button className="btn" onClick={() => setStep("profile")}>
              继续
            </button>
          </div>
        )}

        {step === "profile" && (
          <div className="onboarding__step">
            <label className="form__label">
              Demo Profile 名称
              <input
                className="form__input"
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
              />
            </label>
            {error && <p className="form__error">{error}</p>}
            <div className="modal__actions">
              <button className="btn btn--ghost" onClick={finish}>
                跳过创建
              </button>
              <button className="btn" disabled={busy} onClick={() => void createDemo()}>
                {busy ? "创建中…" : "创建 Demo Profile"}
              </button>
            </div>
          </div>
        )}

        {step === "done" && (
          <div className="onboarding__step">
            <p className="onboarding__ok">设置完成。可在 Profiles 页启动浏览器或运行检测。</p>
            <button className="btn" onClick={finish}>
              进入概览
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
