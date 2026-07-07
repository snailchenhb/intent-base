import { useCallback, useEffect, useState } from "react";
import { getProfile } from "../api/client";
import { formatError } from "../api/errors";
import type { ProfileDetail } from "../api/types";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingBlock } from "../components/LoadingBlock";
import { PersonaSummaryCard } from "../components/PersonaSummaryCard";
import { ProfileActions } from "../components/ProfileActions";
import { SaveTemplateDialog } from "../components/SaveTemplateDialog";
import { ProfileRuntimeBadge } from "../components/ProfileRuntimeBadge";
import { ProxyConfigForm } from "../components/ProxyConfigForm";
import { PathField } from "../components/PathField";
import type { Navigate, ProfileTab } from "../navigation";
import { LogsPage } from "./LogsPage";
import { ProfileEditPage } from "./ProfileEditPage";
import { ReportsPage } from "./ReportsPage";

interface Props {
  profileId: string;
  tab: ProfileTab;
  navigate: Navigate;
}

const TABS: Array<{ id: ProfileTab; label: string }> = [
  { id: "overview", label: "概览" },
  { id: "persona", label: "指纹" },
  { id: "proxy", label: "代理" },
  { id: "logs", label: "日志" },
  { id: "reports", label: "报告" },
];

export function ProfileDetailPage({ profileId, tab, navigate }: Props) {
  const [detail, setDetail] = useState<ProfileDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setDetail(await getProfile(profileId));
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useEffect(() => {
    void load();
  }, [load]);

  const goTab = (next: ProfileTab) =>
    navigate({ name: "profile", profileId, tab: next });

  if (loading) return <LoadingBlock label="加载 Profile…" />;
  if (error && !detail)
    return <ErrorBanner error={error} onRetry={() => void load()} />;
  if (!detail) return null;

  return (
    <section className="page">
      <div className="detail__header">
        <button
          className="link"
          onClick={() => navigate({ name: "profiles" })}
        >
          ← 返回列表
        </button>
        <div className="detail__title-row">
          <h2 className="detail__title">{detail.name}</h2>
          <ProfileRuntimeBadge
            status={detail.status}
            pid={detail.runtime?.pid}
            lastError={detail.runtime?.lastError}
          />
        </div>
        <ProfileActions
          profile={{
            id: detail.id,
            name: detail.name,
            remark: detail.remark,
            tags: detail.tags,
            status: detail.status,
            proxyLabel: null,
            updatedAt: detail.updatedAt,
            lastLaunchedAt: null,
          }}
          status={detail.status}
          onChanged={load}
          navigate={navigate}
          showDetail={false}
        />
      </div>

      <nav className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tabs__item${tab === t.id ? " tabs__item--active" : ""}`}
            onClick={() => goTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <ErrorBanner error={error} />

      {tab === "overview" && (
        <div className="card">
          <div className="card__header">
            <h3>基础信息</h3>
            <div className="dashboard__actions">
              <button
                className="btn btn--ghost btn--sm"
                onClick={() => setSaveTemplateOpen(true)}
              >
                另存为模板
              </button>
              <button
                className="btn btn--ghost btn--sm"
                onClick={() => setEditing(true)}
              >
                编辑
              </button>
            </div>
          </div>
          <dl className="kv">
            <dt>备注</dt>
            <dd>{detail.remark || "—"}</dd>
            <dt>标签</dt>
            <dd>
              {detail.tags.length > 0 ? (
                <span className="profile-list__tags">
                  {detail.tags.map((tg) => (
                    <span key={tg} className="tag">
                      {tg}
                    </span>
                  ))}
                </span>
              ) : (
                "—"
              )}
            </dd>
            <dt>状态</dt>
            <dd>{detail.status}</dd>
            <dt>CDP</dt>
            <dd className="kv__mono">{detail.runtime?.cdpEndpoint ?? "—"}</dd>
          </dl>

          <h4 className="card__subhead">本地路径</h4>
          <div className="path-list">
            <PathField label="数据目录" path={detail.userDataPath} />
            <PathField label="Persona" path={detail.personaPath} reveal />
            <PathField label="报告目录" path={detail.reportDir} />
            <PathField label="日志目录" path={detail.logDir} />
            {detail.runtime?.browserLogPath && (
              <PathField
                label="浏览器日志"
                path={detail.runtime.browserLogPath}
                reveal
              />
            )}
          </div>
        </div>
      )}

      {tab === "persona" && (
        <div className="card">
          <PersonaSummaryCard
            profileId={detail.id}
            profileStatus={detail.status}
            onClose={() => goTab("overview")}
          />
        </div>
      )}

      {tab === "proxy" && (
        <div className="card">
          <ProxyConfigForm
            profileId={detail.id}
            profileStatus={detail.status}
            onChanged={load}
            onClose={() => goTab("overview")}
          />
        </div>
      )}

      {tab === "logs" && <LogsPage profileId={detail.id} navigate={navigate} />}

      {tab === "reports" && (
        <ReportsPage profileId={detail.id} navigate={navigate} />
      )}

      {editing && (
        <ProfileEditPage
          profile={{
            id: detail.id,
            name: detail.name,
            remark: detail.remark,
            tags: detail.tags,
          }}
          onUpdated={() => {
            setEditing(false);
            void load();
          }}
          onCancel={() => setEditing(false)}
        />
      )}

      <SaveTemplateDialog
        profileId={detail.id}
        profileName={detail.name}
        open={saveTemplateOpen}
        onClose={() => setSaveTemplateOpen(false)}
      />
    </section>
  );
}
