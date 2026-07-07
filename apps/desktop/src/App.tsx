import { useState } from "react";
import { AppShell } from "./components/AppShell";
import type { AppPage } from "./navigation";
import { AppStateProvider } from "./state/appState";
import { DashboardPage } from "./pages/DashboardPage";
import { ProfileListPage } from "./pages/ProfileListPage";
import { ProfileDetailPage } from "./pages/ProfileDetailPage";
import { ReportsPage } from "./pages/ReportsPage";
import { ReportDetailPage } from "./pages/ReportDetailPage";
import { LogsPage } from "./pages/LogsPage";
import { SettingsPage } from "./pages/SettingsPage";
import {
  isOnboardingComplete,
  OnboardingPage,
} from "./pages/OnboardingPage";

interface PageMeta {
  title: string;
  subtitle?: string;
}

function metaForPage(page: AppPage): PageMeta {
  switch (page.name) {
    case "dashboard":
      return { title: "概览", subtitle: "服务状态与快捷操作" };
    case "profiles":
      return { title: "Profiles", subtitle: "管理浏览器环境" };
    case "profile":
      return { title: "Profile 详情" };
    case "reports":
      return { title: "检测报告" };
    case "report":
      return { title: "报告详情" };
    case "logs":
      return { title: "日志" };
    case "settings":
      return { title: "设置" };
    case "onboarding":
      return { title: "首次设置", subtitle: "安装后向导" };
  }
}

function renderPage(page: AppPage, navigate: (page: AppPage) => void) {
  switch (page.name) {
    case "dashboard":
      return <DashboardPage navigate={navigate} />;
    case "profiles":
      return <ProfileListPage navigate={navigate} />;
    case "profile":
      return (
        <ProfileDetailPage
          profileId={page.profileId}
          tab={page.tab ?? "overview"}
          navigate={navigate}
        />
      );
    case "reports":
      return <ReportsPage profileId={page.profileId} navigate={navigate} />;
    case "report":
      return (
        <ReportDetailPage
          profileId={page.profileId}
          reportId={page.reportId}
          navigate={navigate}
        />
      );
    case "logs":
      return <LogsPage profileId={page.profileId} navigate={navigate} />;
    case "settings":
      return <SettingsPage navigate={navigate} />;
    case "onboarding":
      return (
        <OnboardingPage
          navigate={navigate}
          onComplete={() => navigate({ name: "dashboard" })}
        />
      );
  }
}

function AppInner() {
  const [page, setPage] = useState<AppPage>(() =>
    isOnboardingComplete() ? { name: "dashboard" } : { name: "onboarding" }
  );
  const meta = metaForPage(page);
  return (
    <AppShell
      page={page}
      title={meta.title}
      subtitle={meta.subtitle}
      onNavigate={setPage}
    >
      {renderPage(page, setPage)}
    </AppShell>
  );
}

export function App() {
  return (
    <AppStateProvider>
      <AppInner />
    </AppStateProvider>
  );
}
