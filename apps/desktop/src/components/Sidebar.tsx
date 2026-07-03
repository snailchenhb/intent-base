import type { AppPage, NavSection } from "../navigation";
import { sectionForPage } from "../navigation";

interface Props {
  page: AppPage;
  onNavigate: (page: AppPage) => void;
}

const ITEMS: Array<{ section: NavSection; label: string; page: AppPage }> = [
  { section: "dashboard", label: "概览", page: { name: "dashboard" } },
  { section: "profiles", label: "Profiles", page: { name: "profiles" } },
  { section: "reports", label: "检测报告", page: { name: "reports" } },
  { section: "logs", label: "日志", page: { name: "logs" } },
  { section: "settings", label: "设置", page: { name: "settings" } },
];

export function Sidebar({ page, onNavigate }: Props) {
  const active = sectionForPage(page);
  return (
    <nav className="sidebar">
      <div className="sidebar__brand">
        <span className="sidebar__logo">IB</span>
        <span className="sidebar__brand-name">intent-base</span>
      </div>
      <ul className="sidebar__nav">
        {ITEMS.map((item) => (
          <li key={item.section}>
            <button
              className={`sidebar__item${
                active === item.section ? " sidebar__item--active" : ""
              }`}
              onClick={() => onNavigate(item.page)}
            >
              {item.label}
            </button>
          </li>
        ))}
      </ul>
      <div className="sidebar__footer muted">阶段 9 · 本地 UI</div>
    </nav>
  );
}
