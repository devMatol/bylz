import {
  computeErrorFingerprint,
  maskSensitiveJson,
  maskSensitiveText,
} from "./error-masking.ts";

export type AppErrorSeverity = "info" | "warning" | "error" | "critical";

export interface EdgeErrorContext {
  functionName: string;
  err: unknown;
  req?: Request;
  severity?: AppErrorSeverity;
  source?: string;
  companyId?: string | null;
  userId?: string | null;
  route?: string | null;
  details?: Record<string, unknown>;
  supabaseUrl?: string;
  serviceKey?: string;
  fetchImpl?: typeof fetch;
}

function readEnv(key: string): string {
  const denoEnv = (
    globalThis as unknown as {
      Deno?: { env?: { get?: (k: string) => string | undefined } };
    }
  ).Deno?.env;
  if (denoEnv && typeof denoEnv.get === "function") {
    return (denoEnv.get(key) || "").trim();
  }
  const nodeEnv = (
    globalThis as unknown as {
      process?: { env?: Record<string, string | undefined> };
    }
  ).process?.env;
  if (nodeEnv) {
    return (nodeEnv[key] || "").trim();
  }
  return "";
}

export function extractSafeRequestPath(req?: Request): string | null {
  if (!req?.url) return null;
  try {
    const parsed = new URL(req.url);
    return parsed.pathname || null;
  } catch {
    return null;
  }
}

export function formatSafeErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return maskSensitiveText(err.message || err.name || "Erreur inconnue").slice(0, 1500);
  }
  if (typeof err === "string") {
    return maskSensitiveText(err).slice(0, 1500);
  }
  try {
    return maskSensitiveText(JSON.stringify(err)).slice(0, 1500);
  } catch {
    return "Erreur inconnue";
  }
}

function extractSafeStack(err: unknown): string | null {
  if (!(err instanceof Error) || !err.stack) return null;
  const lines = err.stack.split("\n").slice(0, 8).join("\n");
  return maskSensitiveText(lines).slice(0, 1800);
}

/**
 * Journalise une erreur d'Edge Function dans `public.app_errors` via `record_app_error`.
 * Masque systématiquement secrets et IBAN. Ne lève jamais d'exception.
 */
export async function logEdgeFunctionError(ctx: EdgeErrorContext): Promise<boolean> {
  try {
    const supabaseUrl = (ctx.supabaseUrl || readEnv("SUPABASE_URL")).replace(/\/+$/, "");
    const serviceKey = ctx.serviceKey || readEnv("SUPABASE_SERVICE_ROLE_KEY");
    const fetchFn = ctx.fetchImpl || globalThis.fetch;

    const source = ctx.source || "edge_function";
    const severity: AppErrorSeverity = ctx.severity || "error";
    const message = formatSafeErrorMessage(ctx.err);
    const route = ctx.route ?? extractSafeRequestPath(ctx.req);
    const stack = extractSafeStack(ctx.err);
    const details = maskSensitiveJson({
      ...(ctx.details || {}),
      method: ctx.req?.method || null,
      stack,
    }) as Record<string, unknown>;

    const fingerprint = computeErrorFingerprint({
      source,
      functionName: ctx.functionName,
      route,
      message,
    });

    console.error(
      `[${ctx.functionName}] ${severity.toUpperCase()}: ${message}`,
    );

    if (!supabaseUrl || !serviceKey || typeof fetchFn !== "function") {
      return false;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetchFn(`${supabaseUrl}/rest/v1/rpc/record_app_error`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
        body: JSON.stringify({
          p_source: source,
          p_severity: severity,
          p_message: message,
          p_details: details,
          p_company_id: ctx.companyId || null,
          p_user_id: ctx.userId || null,
          p_function_name: ctx.functionName,
          p_route: route,
          p_fingerprint: fingerprint,
        }),
        signal: controller.signal,
      });
      return res.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}
