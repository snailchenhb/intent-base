export interface HealthResponse {
  ok: boolean;
  service: string;
  version: string;
}

export type ProfileStatus =
  | "stopped"
  | "starting"
  | "running"
  | "stopping"
  | "failed";

export interface ProfileSummary {
  id: string;
  name: string;
  remark: string;
  tags: string[];
  status: ProfileStatus;
  proxyLabel: string | null;
  updatedAt: string;
  lastLaunchedAt: string | null;
}

export interface ProfileRuntime {
  pid: number | null;
  cdpEndpoint: string | null;
  devtoolsPort: number | null;
  browserLogPath: string | null;
  startedAt: string | null;
  stoppedAt: string | null;
  lastError: string | null;
}

export interface ProfileDetail {
  id: string;
  name: string;
  remark: string;
  tags: string[];
  seed: string;
  fingerprintSchemaVersion: number;
  userDataPath: string;
  personaPath: string;
  reportDir: string;
  logDir: string;
  status: ProfileStatus;
  runtime: ProfileRuntime | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProfileRequest {
  name: string;
  remark?: string;
  tags: string[];
  seed?: string | null;
}

export interface UpdateProfileRequest {
  name?: string;
  remark?: string;
  tags?: string[];
}

export interface ProfileListResponse {
  items: ProfileSummary[];
}

export interface PersonaConsistencyWarning {
  code: string;
  message: string;
}

export interface PersonaPreviewResponse {
  persona: PersonaV1;
  suggestedTimezoneId: string | null;
  proxyGeo: ProxyGeo | null;
  warnings: PersonaConsistencyWarning[];
  timezoneAligned: boolean;
}

export interface LaunchProfileRequest {
  blockOnGeoMismatch?: boolean;
  acknowledgeGeoWarnings?: boolean;
}

export interface LaunchProfileResponse {
  profileId: string;
  status: ProfileStatus;
  pid: number;
  cdpEndpoint: string;
  devtoolsPort: number;
  userDataPath: string;
  browserLogPath: string;
  warnings?: PersonaConsistencyWarning[];
}

export interface StopProfileResponse {
  profileId: string;
  status: ProfileStatus;
  exitCode: number | null;
}

export interface ProfileStatusResponse {
  profileId: string;
  status: ProfileStatus;
  pid: number | null;
  cdpEndpoint: string | null;
  startedAt: string | null;
  stoppedAt: string | null;
  lastError: string | null;
}

export type ProxyType = "http" | "https" | "socks5";

export type ProxyCheckStatus = "untested" | "success" | "failed";

export type ProxyErrorCode =
  | "DNS_FAILED"
  | "TCP_TIMEOUT"
  | "TCP_REFUSED"
  | "AUTH_FAILED"
  | "TLS_FAILED"
  | "HTTP_FAILED"
  | "EXIT_IP_FAILED"
  | "INVALID_CONFIG"
  | "UNKNOWN";

export interface ProxyGeo {
  country: string | null;
  region: string | null;
  city: string | null;
  timezone: string | null;
  asn: string | null;
}

export interface ProxyCheckResult {
  status: ProxyCheckStatus;
  errorCode: ProxyErrorCode | null;
  errorMessage: string | null;
  exitIp: string | null;
  geo: ProxyGeo | null;
  latencyMs: number | null;
  checkedAt: string;
}

export interface ProxyConfigRequest {
  proxyType: ProxyType;
  host: string;
  port: number;
  username?: string | null;
  /** Omit to keep the existing stored password on update. */
  password?: string | null;
  bypassList: string[];
}

export interface ProxyConfigDetail {
  proxyType: ProxyType;
  host: string;
  port: number;
  username: string | null;
  hasPassword: boolean;
  bypassList: string[];
  lastCheck: ProxyCheckResult | null;
}

export type WebRtcPolicy =
  | "disable_non_proxied_udp"
  | "default_public_interface_only";

export interface PersonaScreen {
  width: number;
  height: number;
  deviceScaleFactor: number;
  taskbarReservedHeight?: number;
  taskbarReservedWidth?: number;
  availTop?: number;
  availLeft?: number;
}

export interface UserAgentBrandVersion {
  brand: string;
  version: string;
}

export interface UserAgentMetadata {
  platform: string;
  platformVersion: string;
  architecture: string;
  bitness: string;
  mobile: boolean;
  brands: UserAgentBrandVersion[];
  fullVersionList: UserAgentBrandVersion[];
}

export interface PersonaV1 {
  schemaVersion: number;
  seed: string;
  ua: string;
  uaMetadata: UserAgentMetadata;
  acceptLanguage: string;
  languages: string[];
  timezoneId: string;
  screen: PersonaScreen;
  hardwareConcurrency: number;
  deviceMemory: number;
  canvasNoiseSeed: string;
  audioNoiseSeed: string;
  fontsSeed: string;
  webglVendor: string;
  webglRenderer: string;
  webglParamsProfile?: string;
  canvasDitherPreset?: string;
  webrtcPolicy: WebRtcPolicy;
}

export interface ApiErrorBody {
  code: string;
  message: string;
}

// --- v1.0.0: profile bundle import/export (Profile Service HTTP) ---

export interface ProfileBundleV1 {
  schemaVersion: number;
  exportedAt: string;
  profiles: BundleProfileEntry[];
  options?: {
    includeUserData?: boolean;
    includeReports?: boolean;
  };
}

export interface BundleProfileEntry {
  id: string;
  name: string;
  seed: string;
  remark?: string | null;
  tags: string[];
  persona: PersonaV1;
  proxy?: ProxyConfigRequest | null;
}

export type ImportConflictStrategy = "skip" | "rename" | "replace";

export interface ImportProfilesRequest {
  bundle: ProfileBundleV1;
  strategy?: ImportConflictStrategy;
}

export interface ImportPreviewResponse {
  toCreate: number;
  toSkip: number;
  toReplace: number;
  conflicts: Array<{ sourceId: string; reason: string }>;
  needsRegeneration: string[];
}

export interface ImportProfilesResponse {
  created: ProfileDetail[];
  skipped: string[];
  replaced: string[];
  needsRegeneration: string[];
}

// --- v1.0.0: reports index (Profile Service HTTP) ---

export interface ReportIndexEntry {
  id: string;
  profileId: string;
  createdAt: string;
  suite: string;
  status: ReportStatus;
  canvasHash?: string | null;
  audioHash?: string | null;
  webrtcLocalIpLeak?: boolean | null;
  errorCount: number;
  targetOk: number;
  targetTotal: number;
  preset?: string | null;
  timezoneAligned?: boolean | null;
}

export interface ReportListResponse {
  items: ReportIndexEntry[];
  total: number;
  limit: number;
  offset: number;
}

export interface ReportCompareResponse {
  baseline: string;
  current: string;
  changed: boolean;
  changes: ReportChange[];
}

// --- v1.0.0: profile templates (PR4) ---

export interface TemplateSummary {
  id: string;
  name: string;
  description: string;
  seed: string;
  tags: string[];
  builtin: boolean;
  updatedAt?: string | null;
}

export interface TemplateListResponse {
  items: TemplateSummary[];
}

export interface CreateFromTemplateRequest {
  templateId: string;
  name?: string;
  remark?: string | null;
  tags?: string[];
}

export interface SaveTemplateRequest {
  profileId: string;
  id?: string;
  name?: string;
  description?: string;
}

export interface ProfileTemplateV1 {
  schemaVersion: number;
  id: string;
  name: string;
  description: string;
  seed: string;
  tags: string[];
  persona: PersonaV1;
  proxy?: ProxyConfigRequest | null;
  builtin: boolean;
  updatedAt?: string | null;
}

export interface SaveTemplateResponse {
  template: ProfileTemplateV1;
}

export interface CreateFromTemplateResponse {
  profile: ProfileDetail;
}

// --- Stage 9: logs / reports / detection / settings (served by Tauri) ---

export type LogKind = "service" | "browser" | "detection";

export interface LogFileSummary {
  id: string;
  profileId: string | null;
  kind: LogKind;
  path: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface LogReadResponse {
  path: string;
  content: string;
  truncated: boolean;
  totalBytes: number;
}

export type DetectionSuite =
  | "basic"
  | "canvas-audio-webrtc"
  | "worker-webgl"
  | "fonts"
  | "hardware-deep"
  | "webgl-deep"
  | "fingerprintjs-local"
  | "creepjs-stable"
  | "botty-basic"
  | "client-hints"
  | "locale"
  | "p1-local"
  | "all";

export interface DetectionRunRequest {
  profileId: string;
  suite: DetectionSuite;
  urls: string[];
  diffAgainst?: string | null;
}

export interface DetectionRunResponse {
  profileId: string;
  reportId: string;
  reportPath: string;
  summaryPath: string;
  screenshotPaths: string[];
  createdAt: string;
}

export type ReportStatus = "success" | "partial" | "failed";

export interface ReportSummary {
  id: string;
  profileId: string;
  path: string;
  createdAt: string;
  suite: string;
  status: ReportStatus;
  canvasHash?: string | null;
  audioHash?: string | null;
  webrtcLocalIpLeak?: boolean | null;
  errorCount: number;
}

export interface ReportChange {
  path: string;
  before: unknown;
  after: unknown;
}

export interface ReportDiff {
  changed: boolean;
  changes: ReportChange[];
}

export interface ReportDetail {
  summary: ReportSummary;
  reportJson: unknown;
  screenshots: string[];
  htmlFiles: string[];
  diff: ReportDiff | null;
}

export interface DesktopSettings {
  serviceUrl: string;
  dataDir: string;
  chromiumPath: string | null;
  reportsDir: string;
  closeToTray: boolean;
  autoStartService: boolean;
  detectionRunnerCommand: string | null;
  logTailBytes: number;
}

export interface ServiceHealth {
  running: boolean;
  ok: boolean;
  service: string | null;
  version: string | null;
  pid: number | null;
  startedAt: string | null;
  message: string | null;
}
