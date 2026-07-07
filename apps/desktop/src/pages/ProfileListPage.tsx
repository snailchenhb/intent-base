import { useCallback, useEffect, useMemo, useState } from "react";
import { listProfiles } from "../api/client";
import { formatError } from "../api/errors";
import type { ProfileStatus, ProfileSummary } from "../api/types";
import { ErrorBanner } from "../components/ErrorBanner";
import { ProfileTable } from "../components/ProfileTable";
import type { Navigate } from "../navigation";
import { useProfileRuntimePolling } from "../state/polling";
import { ProfileCreatePage } from "./ProfileCreatePage";
import {
  ProfileExportDialog,
  ProfileImportPage,
} from "../components/ProfileBundleDialog";

interface Props {
  navigate: Navigate;
}

const STATUS_OPTIONS: Array<{ value: ProfileStatus | "all"; label: string }> = [
  { value: "all", label: "全部状态" },
  { value: "running", label: "运行中" },
  { value: "stopped", label: "已停止" },
  { value: "starting", label: "启动中" },
  { value: "stopping", label: "停止中" },
  { value: "failed", label: "失败" },
];

export function ProfileListPage({ navigate }: Props) {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<ProfileSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<ProfileStatus | "all">(
    "all"
  );
  const [tagFilter, setTagFilter] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await listProfiles();
      setItems(result.items);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const { runtime, refresh } = useProfileRuntimePolling(items, true);

  const reload = useCallback(async () => {
    await load();
    await refresh();
  }, [load, refresh]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    items.forEach((p) => p.tags.forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((p) => {
      const liveStatus = runtime[p.id]?.status ?? p.status;
      if (statusFilter !== "all" && liveStatus !== statusFilter) return false;
      if (tagFilter && !p.tags.includes(tagFilter)) return false;
      if (q) {
        const haystack = `${p.name} ${p.remark} ${p.tags.join(" ")}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [items, runtime, query, statusFilter, tagFilter]);

  return (
    <section className="page">
      <div className="page__toolbar">
        <input
          className="form__input toolbar__search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索名称 / 备注 / 标签"
        />
        <select
          className="form__input toolbar__select"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as ProfileStatus | "all")
          }
        >
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <select
          className="form__input toolbar__select"
          value={tagFilter ?? ""}
          onChange={(e) => setTagFilter(e.target.value || null)}
        >
          <option value="">全部标签</option>
          {allTags.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <div className="toolbar__spacer" />
        <button className="btn btn--ghost" onClick={() => setImportOpen(true)}>
          导入
        </button>
        <button className="btn btn--ghost" onClick={() => setExportOpen(true)}>
          导出
        </button>
        <button className="btn btn--ghost" onClick={() => void reload()}>
          刷新
        </button>
        <button className="btn" onClick={() => setCreating(true)}>
          新建 Profile
        </button>
      </div>

      <ErrorBanner error={error} onRetry={() => void load()} />

      <ProfileTable
        loading={loading}
        profiles={filtered}
        runtime={runtime}
        onChanged={reload}
        navigate={navigate}
        emptyAction={
          <button className="btn" onClick={() => setCreating(true)}>
            新建 Profile
          </button>
        }
      />

      {exportOpen && (
        <ProfileExportDialog
          profiles={items}
          onClose={() => setExportOpen(false)}
          onDone={() => {
            setExportOpen(false);
          }}
        />
      )}

      {importOpen && (
        <ProfileImportPage
          onClose={() => setImportOpen(false)}
          onDone={() => {
            setImportOpen(false);
            void reload();
          }}
        />
      )}

      {creating && (
        <ProfileCreatePage
          onCreated={() => {
            setCreating(false);
            void reload();
          }}
          onCancel={() => setCreating(false)}
        />
      )}
    </section>
  );
}
