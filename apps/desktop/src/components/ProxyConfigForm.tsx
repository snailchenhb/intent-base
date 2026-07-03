import { useEffect, useState, type FormEvent } from "react";
import {
  ApiError,
  checkProxy,
  deleteProxyConfig,
  getProxyConfig,
  upsertProxyConfig,
} from "../api/client";
import type {
  ProfileStatus,
  ProxyCheckResult,
  ProxyConfigDetail,
  ProxyType,
} from "../api/types";
import { ProxyCheckResultCard } from "./ProxyCheckResultCard";

interface Props {
  profileId: string;
  profileStatus: ProfileStatus;
  onChanged: () => void;
  onClose: () => void;
}

const PROXY_TYPES: ProxyType[] = ["http", "https", "socks5"];

/**
 * Stage 3 per-Profile proxy editor: configure the proxy, run a connectivity
 * check, and view the latest result. The password is never echoed back; leaving
 * it blank on save keeps the stored secret. Editing is disabled while the
 * Profile is not stopped/failed.
 */
export function ProxyConfigForm({
  profileId,
  profileStatus,
  onChanged,
  onClose,
}: Props) {
  const editable = profileStatus === "stopped" || profileStatus === "failed";

  const [loading, setLoading] = useState(true);
  const [existing, setExisting] = useState<ProxyConfigDetail | null>(null);

  const [proxyType, setProxyType] = useState<ProxyType>("http");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [bypassInput, setBypassInput] = useState("");

  const [lastCheck, setLastCheck] = useState<ProxyCheckResult | null>(null);
  const [busy, setBusy] = useState<null | "save" | "check" | "delete">(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getProxyConfig(profileId)
      .then((detail) => {
        if (!active) return;
        applyDetail(detail);
      })
      .catch((err) => {
        if (active) reportError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  const applyDetail = (detail: ProxyConfigDetail | null) => {
    setExisting(detail);
    setLastCheck(detail?.lastCheck ?? null);
    if (detail) {
      setProxyType(detail.proxyType);
      setHost(detail.host);
      setPort(String(detail.port));
      setUsername(detail.username ?? "");
      setBypassInput(detail.bypassList.join("\n"));
    }
    setPassword("");
  };

  const reportError = (err: unknown) => {
    if (err instanceof ApiError) {
      setError(`${err.code}: ${err.message}`);
    } else {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const parseBypass = (): string[] =>
    bypassInput
      .split(/[\n,]/)
      .map((rule) => rule.trim())
      .filter((rule) => rule.length > 0);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const portNum = Number(port);
    if (!host.trim() || !Number.isInteger(portNum) || portNum <= 0 || portNum > 65535) {
      setError("请填写合法的主机和端口（1-65535）。");
      return;
    }

    setBusy("save");
    setError(null);
    try {
      const detail = await upsertProxyConfig(profileId, {
        proxyType,
        host: host.trim(),
        port: portNum,
        username: username.trim() ? username.trim() : null,
        password: password ? password : undefined,
        bypassList: parseBypass(),
      });
      applyDetail(detail);
      onChanged();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(null);
    }
  };

  const runCheck = async () => {
    setBusy("check");
    setError(null);
    try {
      const result = await checkProxy(profileId);
      setLastCheck(result);
      onChanged();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!window.confirm("确认删除该 Profile 的代理配置？")) return;
    setBusy("delete");
    setError(null);
    try {
      await deleteProxyConfig(profileId);
      applyDetail(null);
      setProxyType("http");
      setHost("");
      setPort("");
      setUsername("");
      setBypassInput("");
      onChanged();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="form">
        <p className="muted">加载代理配置…</p>
      </div>
    );
  }

  return (
    <form className="form" onSubmit={save}>
      <p className="form__title">代理配置</p>

      {!editable && (
        <p className="muted">Profile 运行中，无法修改代理配置（仍可检测）。</p>
      )}

      <label className="form__field">
        <span className="form__label">类型</span>
        <select
          className="form__input"
          value={proxyType}
          onChange={(e) => setProxyType(e.target.value as ProxyType)}
          disabled={!editable}
        >
          {PROXY_TYPES.map((t) => (
            <option key={t} value={t}>
              {t.toUpperCase()}
            </option>
          ))}
        </select>
      </label>

      <div className="form__row">
        <label className="form__field form__field--grow">
          <span className="form__label">主机 *</span>
          <input
            className="form__input"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="127.0.0.1"
            disabled={!editable}
          />
        </label>
        <label className="form__field form__field--port">
          <span className="form__label">端口 *</span>
          <input
            className="form__input"
            value={port}
            onChange={(e) => setPort(e.target.value.replace(/[^0-9]/g, ""))}
            placeholder="1080"
            inputMode="numeric"
            disabled={!editable}
          />
        </label>
      </div>

      <label className="form__field">
        <span className="form__label">用户名</span>
        <input
          className="form__input"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="可选"
          autoComplete="off"
          disabled={!editable}
        />
      </label>

      <label className="form__field">
        <span className="form__label">密码</span>
        <input
          className="form__input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={existing?.hasPassword ? "已保存，留空则保留" : "可选"}
          autoComplete="new-password"
          disabled={!editable}
        />
      </label>

      <label className="form__field">
        <span className="form__label">Bypass 列表</span>
        <textarea
          className="form__input"
          value={bypassInput}
          onChange={(e) => setBypassInput(e.target.value)}
          placeholder="每行一条，如 <-loopback> 或 *.example.com"
          rows={2}
          disabled={!editable}
        />
      </label>

      {error && <p className="card__error">{error}</p>}

      {lastCheck && <ProxyCheckResultCard result={lastCheck} />}

      <div className="form__actions">
        <button
          type="button"
          className="btn btn--ghost"
          onClick={onClose}
          disabled={busy !== null}
        >
          关闭
        </button>
        {existing && (
          <button
            type="button"
            className="btn btn--danger"
            onClick={() => void remove()}
            disabled={!editable || busy !== null}
          >
            {busy === "delete" ? "删除中…" : "删除"}
          </button>
        )}
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => void runCheck()}
          disabled={!existing || busy !== null}
        >
          {busy === "check" ? "检测中…" : "检测"}
        </button>
        <button type="submit" className="btn" disabled={!editable || busy !== null}>
          {busy === "save" ? "保存中…" : "保存"}
        </button>
      </div>
    </form>
  );
}
