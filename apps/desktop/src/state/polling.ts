import { useCallback, useEffect, useRef, useState } from "react";
import { getProfileStatus } from "../api/client";
import type { ProfileStatusResponse, ProfileSummary } from "../api/types";

const ACTIVE_STATUSES: ReadonlySet<string> = new Set([
  "starting",
  "running",
  "stopping",
]);

/**
 * Poll runtime status for the active Profiles in a list. Stopped/failed
 * Profiles are not polled. Polling pauses when the document is hidden and
 * resumes (with an immediate refresh) on visibility/focus.
 */
export function useProfileRuntimePolling(
  profiles: ProfileSummary[],
  enabled: boolean,
  intervalMs = 5000
): {
  runtime: Record<string, ProfileStatusResponse>;
  refresh: () => Promise<void>;
} {
  const [runtime, setRuntime] = useState<Record<string, ProfileStatusResponse>>(
    {}
  );
  // Keep the latest list in a ref so the interval callback stays stable.
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;

  const refresh = useCallback(async () => {
    const active = profilesRef.current.filter((p) =>
      ACTIVE_STATUSES.has(p.status)
    );
    if (active.length === 0) {
      setRuntime({});
      return;
    }
    const results = await Promise.allSettled(
      active.map((p) => getProfileStatus(p.id))
    );
    const map: Record<string, ProfileStatusResponse> = {};
    results.forEach((result, index) => {
      if (result.status === "fulfilled") {
        map[active[index].id] = result.value;
      }
    });
    setRuntime(map);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const id = window.setInterval(() => {
      if (document.hidden) return;
      void refresh();
    }, intervalMs);
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [enabled, intervalMs, refresh]);

  return { runtime, refresh };
}
