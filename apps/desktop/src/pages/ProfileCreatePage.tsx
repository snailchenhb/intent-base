import { useEffect, useState, type FormEvent } from "react";
import {
  checkProxy,
  createProfile,
  createProfileFromTemplate,
  getPersonaPreview,
  listTemplates,
  regeneratePersona,
  upsertProxyConfig,
} from "../api/client";
import { formatError } from "../api/errors";
import type { ProxyType, TemplateSummary } from "../api/types";
import { useAppState } from "../state/appState";

interface Props {
  onCreated: () => void;
  onCancel: () => void;
}

const PROXY_TYPES: ProxyType[] = ["http", "https", "socks5"];

/**
 * Stage 9 sectioned Profile creation. Basic info + seed go to the create
 * endpoint; an optional proxy is configured via a follow-up call. Persona
 * hints are derived deterministically from the seed and shown as read-only.
 */
export function ProfileCreatePage({ onCreated, onCancel }: Props) {
  const { notify } = useAppState();

  const [name, setName] = useState("");
  const [remark, setRemark] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [seed, setSeed] = useState("");

  const [useProxy, setUseProxy] = useState(false);
  const [proxyType, setProxyType] = useState<ProxyType>("http");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [bypassInput, setBypassInput] = useState("");
  const [checkAfter, setCheckAfter] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [templateId, setTemplateId] = useState("");

  useEffect(() => {
    void listTemplates()
      .then((res) => setTemplates(res.items))
      .catch(() => setTemplates([]));
  }, []);

  useEffect(() => {
    if (!templateId) return;
    const selected = templates.find((t) => t.id === templateId);
    if (!selected) return;
    if (!name.trim()) setName(selected.name);
    if (!tagsInput.trim()) {
      setTagsInput(selected.tags.filter((t) => !t.startsWith("template:")).join(", "));
    }
    if (!seed.trim()) setSeed(selected.seed);
  }, [templateId, templates, name, tagsInput, seed]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const tags = tagsInput
      .split(",")
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    let portNum = 0;
    if (useProxy) {
      portNum = Number(port);
      if (!host.trim() || !Number.isInteger(portNum) || portNum <= 0 || portNum > 65535) {
        setError("代理已启用，请填写合法的主机和端口（1-65535）。");
        return;
      }
    }

    setSubmitting(true);
    try {
      const profile = templateId
        ? await createProfileFromTemplate({
            templateId,
            name: name.trim(),
            remark: remark.trim() ? remark.trim() : undefined,
            tags,
          })
        : await createProfile({
            name: name.trim(),
            remark: remark.trim() ? remark.trim() : undefined,
            tags,
            seed: seed.trim() ? seed.trim() : undefined,
          });

      if (useProxy) {
        await upsertProxyConfig(profile.id, {
          proxyType,
          host: host.trim(),
          port: portNum,
          username: username.trim() ? username.trim() : null,
          password: password ? password : undefined,
          bypassList: bypassInput
            .split(/[\n,]/)
            .map((r) => r.trim())
            .filter((r) => r.length > 0),
        });
        if (checkAfter) {
          try {
            const result = await checkProxy(profile.id);
            if (result.status === "success") {
              const geoTz = result.geo?.timezone;
              const geoLabel = geoTz
                ? `${result.exitIp ?? ""} · ${geoTz}`
                : (result.exitIp ?? "");
              notify({
                kind: "success",
                message: `代理检测成功 · ${geoLabel}`,
              });
              try {
                const preview = await getPersonaPreview(profile.id);
                const tzWarn = preview.warnings.find(
                  (w) => w.code === "TIMEZONE_PROXY_COUNTRY_MISMATCH",
                );
                if (tzWarn && preview.suggestedTimezoneId) {
                  const align = window.confirm(
                    `persona 时区 ${preview.persona.timezoneId} ≠ 代理 ${preview.suggestedTimezoneId}。\n\n立即对齐并重建 persona？`,
                  );
                  if (align) {
                    await regeneratePersona(profile.id);
                    notify({
                      kind: "success",
                      message: `persona 已对齐代理时区 · ${preview.suggestedTimezoneId}`,
                    });
                  } else {
                    notify({
                      kind: "warning",
                      message: tzWarn.message,
                    });
                  }
                }
              } catch (previewErr) {
                notify({
                  kind: "warning",
                  message: `预览时区对齐失败 · ${formatError(previewErr)}`,
                });
              }
            } else {
              notify({
                kind: "warning",
                message: `代理检测失败 · ${result.errorCode ?? "UNKNOWN"}`,
              });
            }
          } catch (err) {
            notify({ kind: "warning", message: `代理检测失败 · ${formatError(err)}` });
          }
        }
      }

      notify({ kind: "success", message: `已创建 · ${profile.name}` });
      onCreated();
    } catch (err) {
      setError(formatError(err));
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={submitting ? undefined : onCancel}>
      <div
        className="modal modal--wide"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="modal__title">新建 Profile</h3>
        <form className="form modal__body" onSubmit={submit}>
          <fieldset className="form__section">
            <legend className="form__legend">基础信息</legend>
            {templates.length > 0 && (
              <label className="form__field">
                <span className="form__label">从模板创建</span>
                <select
                  className="form__input"
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                >
                  <option value="">不使用模板（自定义 seed）</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.builtin ? "[内置] " : ""}
                      {t.name}
                    </option>
                  ))}
                </select>
                {templateId && (
                  <span className="muted">
                    {templates.find((t) => t.id === templateId)?.description}
                  </span>
                )}
              </label>
            )}
            <label className="form__field">
              <span className="form__label">名称 *</span>
              <input
                className="form__input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Amazon US 01"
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
                placeholder="可选"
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
            <label className="form__field">
              <span className="form__label">Seed</span>
              <input
                className="form__input"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                placeholder="留空则自动生成"
                maxLength={128}
                disabled={Boolean(templateId)}
              />
            </label>
          </fieldset>

          <fieldset className="form__section">
            <legend className="form__legend">
              <label className="form__inline-check">
                <input
                  type="checkbox"
                  checked={useProxy}
                  onChange={(e) => setUseProxy(e.target.checked)}
                />
                代理（可选）
              </label>
            </legend>
            {useProxy && (
              <>
                <label className="form__field">
                  <span className="form__label">类型</span>
                  <select
                    className="form__input"
                    value={proxyType}
                    onChange={(e) => setProxyType(e.target.value as ProxyType)}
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
                    />
                  </label>
                  <label className="form__field form__field--port">
                    <span className="form__label">端口 *</span>
                    <input
                      className="form__input"
                      value={port}
                      onChange={(e) =>
                        setPort(e.target.value.replace(/[^0-9]/g, ""))
                      }
                      placeholder="1080"
                      inputMode="numeric"
                    />
                  </label>
                </div>
                <div className="form__row">
                  <label className="form__field form__field--grow">
                    <span className="form__label">用户名</span>
                    <input
                      className="form__input"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="可选"
                      autoComplete="off"
                    />
                  </label>
                  <label className="form__field form__field--grow">
                    <span className="form__label">密码</span>
                    <input
                      className="form__input"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="可选"
                      autoComplete="new-password"
                    />
                  </label>
                </div>
                <label className="form__field">
                  <span className="form__label">Bypass 列表</span>
                  <textarea
                    className="form__input"
                    value={bypassInput}
                    onChange={(e) => setBypassInput(e.target.value)}
                    placeholder="每行一条，如 <-loopback> 或 *.example.com"
                    rows={2}
                  />
                </label>
                <label className="form__inline-check">
                  <input
                    type="checkbox"
                    checked={checkAfter}
                    onChange={(e) => setCheckAfter(e.target.checked)}
                  />
                  创建后立即检测
                </label>
              </>
            )}
          </fieldset>

          <fieldset className="form__section">
            <legend className="form__legend">指纹 Persona</legend>
            <p className="muted">
              语言 / 时区 / 屏幕 / CPU / 内存 / WebRTC 等指纹特征由 seed
              自动生成，创建后可在 Profile 详情中查看。
            </p>
          </fieldset>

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
              {submitting ? "创建中…" : "创建"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
