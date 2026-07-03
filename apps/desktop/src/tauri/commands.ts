/**
 * Thin wrappers over the Tauri command layer. Every local-file capability
 * (logs, reports, detection, settings, path open/reveal, service lifecycle)
 * goes through `invoke` so the renderer never touches the filesystem directly.
 *
 * When the UI runs in a plain browser (e.g. `vite dev` without Tauri) the
 * commands are unavailable; callers receive a stable `TAURI_UNAVAILABLE` error
 * instead of a hard crash so the HTTP-only flows keep working.
 */

import { invoke, isTauri } from "@tauri-apps/api/core";
import type {
  DesktopSettings,
  DetectionRunRequest,
  DetectionRunResponse,
  LogFileSummary,
  LogReadResponse,
  ReportDetail,
  ReportSummary,
  ServiceHealth,
} from "../api/types";

export function tauriAvailable(): boolean {
  return isTauri();
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) {
    throw "TAURI_UNAVAILABLE: 该功能需在桌面应用内运行";
  }
  return invoke<T>(command, args);
}

// --- settings ---

export function getDesktopSettings(): Promise<DesktopSettings> {
  return call<DesktopSettings>("get_desktop_settings");
}

export function saveDesktopSettings(
  settings: DesktopSettings
): Promise<DesktopSettings> {
  return call<DesktopSettings>("save_desktop_settings", { settings });
}

// --- service lifecycle ---

export function getServiceStatus(): Promise<ServiceHealth> {
  return call<ServiceHealth>("get_service_status");
}

export function ensureProfileService(): Promise<ServiceHealth> {
  return call<ServiceHealth>("ensure_profile_service");
}

export function stopProfileService(): Promise<void> {
  return call<void>("stop_profile_service");
}

// --- logs ---

export function listLogs(profileId?: string): Promise<LogFileSummary[]> {
  return call<LogFileSummary[]>("list_logs", { profileId: profileId ?? null });
}

export function readLog(
  path: string,
  tailBytes?: number
): Promise<LogReadResponse> {
  return call<LogReadResponse>("read_log", {
    path,
    tailBytes: tailBytes ?? null,
  });
}

// --- reports ---

export function listReports(profileId?: string): Promise<ReportSummary[]> {
  return call<ReportSummary[]>("list_reports", {
    profileId: profileId ?? null,
  });
}

export function readReport(
  profileId: string,
  reportId: string
): Promise<ReportDetail> {
  return call<ReportDetail>("read_report", { profileId, reportId });
}

export function deleteReport(
  profileId: string,
  reportId: string
): Promise<void> {
  return call<void>("delete_report", { profileId, reportId });
}

export function runDetection(
  input: DetectionRunRequest
): Promise<DetectionRunResponse> {
  return call<DetectionRunResponse>("run_detection", { input });
}

// --- local paths ---

export function revealPath(path: string): Promise<void> {
  return call<void>("reveal_path", { path });
}

export function openPath(path: string): Promise<void> {
  return call<void>("open_path", { path });
}
