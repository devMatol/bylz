import { computeErrorFingerprint, stripPiiFromText } from "./errorMasking.ts";

export interface ClientErrorInput {
  severity?: "info" | "warning" | "error" | "critical";
  kind?: "window_error" | "unhandled_rejection" | "react_boundary" | "manual";
  message: string;
  stack?: string | null;
  componentStack?: string | null;
  route?: string | null;
}

const CLIENT_RATE_LIMIT = 5;
const CLIENT_WINDOW_MS = 60_000;
const DEDUP_WINDOW_MS = 60_000;

let sentTimestamps: number[] = [];
const recentFingerprints = new Map<string, number>();
let listenersInstalled = false;

function readEnv(key: string): string {
  if (typeof import.meta !== "undefined" && (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[key]) {
    return String((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[key]).trim();
  }
  const procEnv = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (procEnv?.[key]) {
    return String(procEnv[key]).trim();
  }
  return "";
}

export function resetBrowserErrorReportingForTests(): void {
  sentTimestamps = [];
  recentFingerprints.clear();
}

export function canSendBrowserError(
  fingerprint: string,
  nowMs = Date.now(),
): boolean {
  const cutoff = nowMs - CLIENT_WINDOW_MS;
  sentTimestamps = sentTimestamps.filter((ts) => ts > cutoff);
  if (sentTimestamps.length >= CLIENT_RATE_LIMIT) {
    return false;
  }

  const lastSent = recentFingerprints.get(fingerprint);
  if (lastSent !== undefined && nowMs - lastSent < DEDUP_WINDOW_MS) {
    return false;
  }

  sentTimestamps.push(nowMs);
  recentFingerprints.set(fingerprint, nowMs);
  return true;
}

export function buildSafeClientErrorPayload(input: ClientErrorInput) {
  const route =
    input.route ??
    (typeof window !== "undefined" ? window.location.pathname : null);

  const safeRoute = route ? stripPiiFromText(route.split("?")[0].split("#")[0]).slice(0, 200) : null;
  const safeMessage = stripPiiFromText(input.message || "Erreur JavaScript").slice(0, 1000);
  const safeStack = input.stack
    ? stripPiiFromText(input.stack.split("\n").slice(0, 8).join("\n")).slice(0, 1500)
    : null;
  const safeComponentStack = input.componentStack
    ? stripPiiFromText(input.componentStack.split("\n").slice(0, 6).join("\n")).slice(0, 800)
    : null;

  return {
    severity: input.severity || "error",
    kind: input.kind || "manual",
    message: safeMessage,
    stack: safeStack,
    componentStack: safeComponentStack,
    route: safeRoute,
  };
}

export async function reportClientError(
  input: ClientErrorInput,
  deps?: {
    supabaseUrl?: string;
    anonKey?: string;
    fetchImpl?: typeof fetch;
    now?: () => number;
  },
): Promise<boolean> {
  try {
    const payload = buildSafeClientErrorPayload(input);
    if (!payload.message) return false;

    const fingerprint = computeErrorFingerprint({
      source: "browser",
      route: payload.route,
      message: payload.message,
    });

    const nowMs = deps?.now ? deps.now() : Date.now();
    if (!canSendBrowserError(fingerprint, nowMs)) {
      return false;
    }

    const supabaseUrl = (deps?.supabaseUrl ?? readEnv("VITE_SUPABASE_URL")).replace(/\/+$/, "");
    const anonKey = deps?.anonKey ?? readEnv("VITE_SUPABASE_ANON_KEY");
    const fetchFn = deps?.fetchImpl ?? (typeof fetch !== "undefined" ? fetch : undefined);

    if (!supabaseUrl || supabaseUrl.includes("placeholder.supabase.co") || !fetchFn) {
      return false;
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (anonKey) {
      headers.apikey = anonKey;
      headers.Authorization = `Bearer ${anonKey}`;
    }

    const res = await fetchFn(`${supabaseUrl}/functions/v1/log-client-error`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      keepalive: true,
    });

    return res.ok;
  } catch {
    return false;
  }
}

export function installGlobalErrorHandlers(): void {
  if (typeof window === "undefined" || listenersInstalled) return;
  listenersInstalled = true;

  window.addEventListener("error", (event: ErrorEvent) => {
    const err = event.error instanceof Error ? event.error : null;
    const msg = err?.message || event.message || "Erreur runtime non interceptée";
    void reportClientError({
      severity: "error",
      kind: "window_error",
      message: msg,
      stack: err?.stack || (event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : null),
    });
  });

  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const err = reason instanceof Error ? reason : null;
    const msg =
      err?.message ||
      (typeof reason === "string" ? reason : "Promesse rejetée sans gestionnaire");
    void reportClientError({
      severity: "error",
      kind: "unhandled_rejection",
      message: msg,
      stack: err?.stack || null,
    });
  });
}
