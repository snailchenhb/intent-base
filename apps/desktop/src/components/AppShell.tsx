import type { ReactNode } from "react";
import type { AppPage } from "../navigation";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { ToastHost } from "./ToastHost";

interface Props {
  page: AppPage;
  title: string;
  subtitle?: string;
  onNavigate: (page: AppPage) => void;
  children: ReactNode;
}

export function AppShell({
  page,
  title,
  subtitle,
  onNavigate,
  children,
}: Props) {
  return (
    <div className="shell">
      <Sidebar page={page} onNavigate={onNavigate} />
      <div className="shell__main">
        <TopBar title={title} subtitle={subtitle} />
        <main className="shell__content">{children}</main>
      </div>
      <ToastHost />
    </div>
  );
}
