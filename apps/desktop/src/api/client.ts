import type {
  ApiErrorBody,
  CreateProfileRequest,
  CreateFromTemplateRequest,
  CreateFromTemplateResponse,
  HealthResponse,
  ImportConflictStrategy,
  ImportPreviewResponse,
  ImportProfilesResponse,
  LaunchProfileRequest,
  LaunchProfileResponse,
  PersonaPreviewResponse,
  PersonaV1,
  ProfileBundleV1,
  ProfileDetail,
  ProfileListResponse,
  ProfileStatusResponse,
  ProxyCheckResult,
  ProxyConfigDetail,
  ProxyConfigRequest,
  ReportCompareResponse,
  ReportListResponse,
  SaveTemplateRequest,
  SaveTemplateResponse,
  StopProfileResponse,
  TemplateListResponse,
  UpdateProfileRequest,
} from "./types";

const DEFAULT_BASE_URL = "http://127.0.0.1:17390/api/v1";

/**
 * Resolve the Profile Service base URL. Overridable at build time via
 * `VITE_INTENT_BASE_API` for non-default ports.
 */
function baseUrl(): string {
  const fromEnv = import.meta.env?.VITE_INTENT_BASE_API as string | undefined;
  return fromEnv && fromEnv.length > 0 ? fromEnv : DEFAULT_BASE_URL;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${baseUrl()}${path}`, {
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    ...init,
  });

  if (!res.ok) {
    let code = "INTERNAL";
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as ApiErrorBody;
      code = body.code ?? code;
      message = body.message ?? message;
    } catch {
      // Non-JSON error body; keep the defaults.
    }
    throw new ApiError(message, code, res.status);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export function getHealth(): Promise<HealthResponse> {
  return request<HealthResponse>("/health");
}

export function listProfiles(): Promise<ProfileListResponse> {
  return request<ProfileListResponse>("/profiles");
}

export function getProfile(profileId: string): Promise<ProfileDetail> {
  return request<ProfileDetail>(`/profiles/${encodeURIComponent(profileId)}`);
}

export function createProfile(
  input: CreateProfileRequest
): Promise<ProfileDetail> {
  return request<ProfileDetail>("/profiles", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateProfile(
  profileId: string,
  input: UpdateProfileRequest
): Promise<ProfileDetail> {
  return request<ProfileDetail>(`/profiles/${encodeURIComponent(profileId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteProfile(profileId: string): Promise<void> {
  return request<void>(`/profiles/${encodeURIComponent(profileId)}`, {
    method: "DELETE",
  });
}

export function launchProfile(
  profileId: string,
  options?: LaunchProfileRequest
): Promise<LaunchProfileResponse> {
  return request<LaunchProfileResponse>(
    `/profiles/${encodeURIComponent(profileId)}/launch`,
    {
      method: "POST",
      body: JSON.stringify(options ?? {}),
    }
  );
}

export function getPersonaPreview(
  profileId: string
): Promise<PersonaPreviewResponse> {
  return request<PersonaPreviewResponse>(
    `/profiles/${encodeURIComponent(profileId)}/persona/preview`
  );
}

export function stopProfile(profileId: string): Promise<StopProfileResponse> {
  return request<StopProfileResponse>(
    `/profiles/${encodeURIComponent(profileId)}/stop`,
    {
      method: "POST",
    }
  );
}

export function getProfileStatus(
  profileId: string
): Promise<ProfileStatusResponse> {
  return request<ProfileStatusResponse>(
    `/profiles/${encodeURIComponent(profileId)}/status`
  );
}

export function getProxyConfig(
  profileId: string
): Promise<ProxyConfigDetail | null> {
  return request<ProxyConfigDetail | null>(
    `/profiles/${encodeURIComponent(profileId)}/proxy`
  );
}

export function upsertProxyConfig(
  profileId: string,
  input: ProxyConfigRequest
): Promise<ProxyConfigDetail> {
  return request<ProxyConfigDetail>(
    `/profiles/${encodeURIComponent(profileId)}/proxy`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    }
  );
}

export function deleteProxyConfig(profileId: string): Promise<void> {
  return request<void>(`/profiles/${encodeURIComponent(profileId)}/proxy`, {
    method: "DELETE",
  });
}

export function getPersona(profileId: string): Promise<PersonaV1> {
  return request<PersonaV1>(
    `/profiles/${encodeURIComponent(profileId)}/persona`
  );
}

export function regeneratePersona(profileId: string): Promise<PersonaV1> {
  return request<PersonaV1>(
    `/profiles/${encodeURIComponent(profileId)}/persona/regenerate`,
    {
      method: "POST",
      body: JSON.stringify({}),
    }
  );
}

export function checkProxy(profileId: string): Promise<ProxyCheckResult> {
  return request<ProxyCheckResult>(
    `/profiles/${encodeURIComponent(profileId)}/proxy/check`,
    {
      method: "POST",
      body: JSON.stringify({ force: true }),
    }
  );
}

export function apiEndpoint(): string {
  return baseUrl();
}

export function exportProfiles(ids?: string[]): Promise<ProfileBundleV1> {
  const query =
    ids && ids.length > 0
      ? `?ids=${encodeURIComponent(ids.join(","))}`
      : "";
  return request<ProfileBundleV1>(`/profiles/export${query}`);
}

export function previewImportProfiles(
  bundle: ProfileBundleV1
): Promise<ImportPreviewResponse> {
  return request<ImportPreviewResponse>("/profiles/import/preview", {
    method: "POST",
    body: JSON.stringify(bundle),
  });
}

export function importProfiles(
  bundle: ProfileBundleV1,
  strategy: ImportConflictStrategy = "rename"
): Promise<ImportProfilesResponse> {
  return request<ImportProfilesResponse>("/profiles/import", {
    method: "POST",
    body: JSON.stringify({ bundle, strategy }),
  });
}

export function listReportsHttp(options?: {
  profileId?: string;
  limit?: number;
  offset?: number;
}): Promise<ReportListResponse> {
  const params = new URLSearchParams();
  if (options?.profileId) params.set("profileId", options.profileId);
  if (options?.limit != null) params.set("limit", String(options.limit));
  if (options?.offset != null) params.set("offset", String(options.offset));
  const qs = params.toString();
  return request<ReportListResponse>(`/reports${qs ? `?${qs}` : ""}`);
}

export function compareReportsHttp(
  profileId: string,
  runA: string,
  runB: string
): Promise<ReportCompareResponse> {
  const params = new URLSearchParams({
    profileId,
    runA,
    runB,
  });
  return request<ReportCompareResponse>(`/reports/compare?${params}`);
}

export function listTemplates(): Promise<TemplateListResponse> {
  return request<TemplateListResponse>("/templates");
}

export function createProfileFromTemplate(
  body: CreateFromTemplateRequest
): Promise<ProfileDetail> {
  return request<CreateFromTemplateResponse>("/profiles/from-template", {
    method: "POST",
    body: JSON.stringify(body),
  }).then((res) => res.profile);
}

export function saveProfileTemplate(
  body: SaveTemplateRequest
): Promise<SaveTemplateResponse> {
  return request<SaveTemplateResponse>("/templates", {
    method: "POST",
    body: JSON.stringify(body),
  });
}
