export type ProfileTab = "overview" | "persona" | "proxy" | "logs" | "reports";

export type AppPage =
  | { name: "dashboard" }
  | { name: "profiles" }
  | { name: "profile"; profileId: string; tab?: ProfileTab }
  | { name: "reports"; profileId?: string }
  | { name: "report"; profileId: string; reportId: string }
  | { name: "logs"; profileId?: string }
  | { name: "settings" }
  | { name: "onboarding" };

export type Navigate = (page: AppPage) => void;

/** Top-level navigation sections shown in the sidebar. */
export type NavSection = "dashboard" | "profiles" | "reports" | "logs" | "settings";

export function sectionForPage(page: AppPage): NavSection {
  switch (page.name) {
    case "dashboard":
      return "dashboard";
    case "profiles":
    case "profile":
      return "profiles";
    case "reports":
    case "report":
      return "reports";
    case "logs":
      return "logs";
    case "settings":
      return "settings";
    case "onboarding":
      return "dashboard";
  }
}
