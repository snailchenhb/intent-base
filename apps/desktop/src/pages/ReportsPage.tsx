import { useCallback, useEffect, useState } from "react";
import { formatError } from "../api/errors";
import type { ReportSummary } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState } from "../components/EmptyState";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingBlock } from "../components/LoadingBlock";
import { ReportCard } from "../components/ReportCard";
import { deleteReport, listReports, tauriAvailable } from "../tauri/commands";
import { useAppState } from "../state/appState";
import type { Navigate } from "../navigation";

interface Props {
  profileId?: string;
  navigate: Navigate;
}

export function ReportsPage({ profileId, navigate }: Props) {
  const { notify } = useAppState();
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ReportSummary | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const items = await listReports(profileId);
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      setReports(items);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const onDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteReport(pendingDelete.profileId, pendingDelete.id);
      notify({ kind: "success", message: "报告已删除" });
      setPendingDelete(null);
      await load();
    } catch (err) {
      notify({ kind: "error", message: formatError(err) });
    } finally {
      setDeleting(false);
    }
  };

  if (!tauriAvailable()) {
    return (
      <EmptyState
        title="报告需在桌面应用内查看"
        hint="浏览器开发模式无法访问本地报告目录。"
      />
    );
  }

  return (
    <section className="page">
      <div className="page__toolbar">
        <h3 className="page__subtitle">
          {profileId ? "Profile 报告" : "全部报告"}
        </h3>
        <div className="toolbar__spacer" />
        <button className="btn btn--ghost" onClick={() => void load()}>
          刷新
        </button>
      </div>

      <ErrorBanner error={error} onRetry={() => void load()} />

      {loading ? (
        <LoadingBlock label="加载报告…" />
      ) : reports.length === 0 ? (
        <EmptyState
          title="暂无报告"
          hint="在 Profile 列表或详情页点击「检测」生成报告。"
        />
      ) : (
        <div className="report-grid">
          {reports.map((r) => (
            <ReportCard
              key={`${r.profileId}/${r.id}`}
              report={r}
              onOpen={() =>
                navigate({
                  name: "report",
                  profileId: r.profileId,
                  reportId: r.id,
                })
              }
              onDelete={() => setPendingDelete(r)}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="删除该报告？"
        body={<p className="muted">将删除该次运行的全部文件，且不可恢复。</p>}
        confirmLabel="删除"
        danger
        busy={deleting}
        onConfirm={() => void onDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  );
}
