import { useCallback, useEffect, useState } from "react";
import { getHealth } from "../api/client";
import { formatError } from "../api/errors";
import type { DesktopSettings } from "../api/types";
import { EmptyState } from "../components/EmptyState";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingBlock } from "../components/LoadingBlock";
import {
  ensureProfileService,
  getDesktopSettings,
  openPath,
  saveDesktopSettings,
  stopProfileService,
  tauriAvailable,
} from "../tauri/commands";
import { useAppState } from "../state/appState";
import type { Navigate } from "../navigation";

interface Props {
  navigate: Navigate;
}

export function SettingsPage(_props: Props) {
  const { notify, refreshService } = useAppState();
  const [settings, setSettings] = useState<DesktopSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setSettings(await getDesktopSettings());
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tauriAvailable()) void load();
    else setLoading(false);
  }, [load]);

  const patch = (next: Partial<DesktopSettings>) =>
    setSettings((cur) => (cur ? { ...cur, ...next } : cur));

  const save = async () => {
    if (!settings) return;
    setBusy("save");
    try {
      const saved = await saveDesktopSettings(settings);
      setSettings(saved);
      notify({ kind: "success", message: "设置已保存" });
    } catch (err) {
      notify({ kind: "error", message: formatError(err) });
    } finally {
      setBusy(null);
    }
  };

  const testConnection = async () => {
    setBusy("test");
    try {
      const health = await getHealth();
      notify({
        kind: health.ok ? "success" : "warning",
        message: health.ok
          ? `连接成功 · ${health.service} ${health.version}`
          : "服务返回异常",
      });
      await refreshService();
    } catch (err) {
      notify({ kind: "error", message: `连接失败 · ${formatError(err)}` });
    } finally {
      setBusy(null);
    }
  };

  const startService = async () => {
    setBusy("start");
    try {
      await ensureProfileService();
      notify({ kind: "success", message: "服务已启动" });
      await refreshService();
    } catch (err) {
      notify({ kind: "error", message: formatError(err) });
    } finally {
      setBusy(null);
    }
  };

  const stopService = async () => {
    setBusy("stop");
    try {
      await stopProfileService();
      notify({ kind: "success", message: "服务已停止" });
      await refreshService();
    } catch (err) {
      notify({ kind: "error", message: formatError(err) });
    } finally {
      setBusy(null);
    }
  };

  const open = (path: string) =>
    void openPath(path).catch((e) =>
      notify({ kind: "error", message: formatError(e) })
    );

  if (!tauriAvailable()) {
    return (
      <EmptyState
        title="设置需在桌面应用内修改"
        hint="浏览器开发模式下无法读取或保存本地设置。"
      />
    );
  }

  if (loading) return <LoadingBlock label="加载设置…" />;
  if (error && !settings)
    return <ErrorBanner error={error} onRetry={() => void load()} />;
  if (!settings) return null;

  return (
    <section className="page">
      <div className="card">
        <div className="card__header">
          <h3>服务与路径</h3>
        </div>
        <form className="form" onSubmit={(e) => e.preventDefault()}>
          <label className="form__field">
            <span className="form__label">Profile Service URL</span>
            <input
              className="form__input"
              value={settings.serviceUrl}
              onChange={(e) => patch({ serviceUrl: e.target.value })}
              placeholder="http://127.0.0.1:17390"
            />
          </label>
          <label className="form__field">
            <span className="form__label">数据目录</span>
            <input
              className="form__input"
              value={settings.dataDir}
              onChange={(e) => patch({ dataDir: e.target.value })}
            />
          </label>
          <label className="form__field">
            <span className="form__label">Chromium 可执行文件</span>
            <input
              className="form__input"
              value={settings.chromiumPath ?? ""}
              onChange={(e) =>
                patch({ chromiumPath: e.target.value || null })
              }
              placeholder="留空使用默认位置"
            />
          </label>
          <label className="form__field">
            <span className="form__label">报告目录</span>
            <input
              className="form__input"
              value={settings.reportsDir}
              onChange={(e) => patch({ reportsDir: e.target.value })}
            />
          </label>
          <label className="form__field">
            <span className="form__label">检测运行器命令</span>
            <input
              className="form__input"
              value={settings.detectionRunnerCommand ?? ""}
              onChange={(e) =>
                patch({ detectionRunnerCommand: e.target.value || null })
              }
              placeholder="如 node E:/.../tools/detection-runner/dist/src/index.js"
            />
          </label>
          <label className="form__field">
            <span className="form__label">日志 tail 大小 (KB)</span>
            <input
              className="form__input"
              value={String(Math.round(settings.logTailBytes / 1024))}
              onChange={(e) =>
                patch({
                  logTailBytes:
                    Math.max(1, Number(e.target.value.replace(/[^0-9]/g, "")) || 1) *
                    1024,
                })
              }
              inputMode="numeric"
            />
          </label>

          <label className="form__inline-check">
            <input
              type="checkbox"
              checked={settings.autoStartService}
              onChange={(e) => patch({ autoStartService: e.target.checked })}
            />
            启动时自动拉起 Profile Service
          </label>
          <label className="form__inline-check">
            <input
              type="checkbox"
              checked={settings.closeToTray}
              onChange={(e) => patch({ closeToTray: e.target.checked })}
            />
            关闭窗口时最小化到托盘
          </label>

          <div className="form__actions form__actions--wrap">
            <button
              className="btn"
              onClick={() => void save()}
              disabled={busy !== null}
            >
              {busy === "save" ? "保存中…" : "保存"}
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => void testConnection()}
              disabled={busy !== null}
            >
              测试服务连接
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => void startService()}
              disabled={busy !== null}
            >
              启动服务
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => void stopService()}
              disabled={busy !== null}
            >
              停止服务
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => open(settings.dataDir)}
            >
              打开数据目录
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => open(settings.reportsDir)}
            >
              打开报告目录
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
