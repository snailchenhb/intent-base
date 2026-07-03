import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getHealth } from "../api/client";
import { formatError } from "../api/errors";
import type { HealthResponse } from "../api/types";

export type ServiceConnState = "checking" | "online" | "offline" | "error";

export interface ServiceState {
  state: ServiceConnState;
  health: HealthResponse | null;
  message: string | null;
}

export type ToastKind = "success" | "error" | "warning" | "info";

export interface ToastInput {
  kind: ToastKind;
  message: string;
  /** Auto-dismiss after this many ms. Defaults to 4000; 0 keeps it sticky. */
  timeoutMs?: number;
}

export interface Toast extends ToastInput {
  id: number;
}

export interface AppState {
  service: ServiceState;
  toasts: Toast[];
  notify(input: ToastInput): void;
  dismiss(id: number): void;
  refreshService(): Promise<void>;
}

const AppStateContext = createContext<AppState | null>(null);

const SERVICE_POLL_MS = 10000;

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [service, setService] = useState<ServiceState>({
    state: "checking",
    health: null,
    message: null,
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      setToasts((current) => [...current, { ...input, id }]);
      const timeout = input.timeoutMs ?? 4000;
      if (timeout > 0) {
        window.setTimeout(() => dismiss(id), timeout);
      }
    },
    [dismiss]
  );

  const refreshService = useCallback(async () => {
    setService((s) => ({ ...s, state: "checking" }));
    try {
      const health = await getHealth();
      setService({
        state: health.ok ? "online" : "error",
        health,
        message: null,
      });
    } catch (err) {
      // fetch throws a TypeError when the service is unreachable.
      const isApi = (err as { name?: string })?.name === "ApiError";
      setService({
        state: isApi ? "error" : "offline",
        health: null,
        message: formatError(err),
      });
    }
  }, []);

  useEffect(() => {
    void refreshService();
    const id = window.setInterval(() => void refreshService(), SERVICE_POLL_MS);
    const onFocus = () => void refreshService();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshService]);

  const value = useMemo<AppState>(
    () => ({ service, toasts, notify, dismiss, refreshService }),
    [service, toasts, notify, dismiss, refreshService]
  );

  return (
    <AppStateContext.Provider value={value}>
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState(): AppState {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error("useAppState must be used within an AppStateProvider");
  }
  return ctx;
}
