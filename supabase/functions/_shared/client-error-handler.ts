import {
  computeErrorFingerprint,
  stripPiiFromClientPayload,
  stripPiiFromText,
} from "./error-masking.ts";

export const MAX_CLIENT_ERROR_BYTES = 8192;
export const CLIENT_ERROR_RATE_LIMIT_PER_MIN = 10;
const RATE_WINDOW_MS = 60_000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface RateBucket {
  timestamps: number[];
}

const ipBuckets = new Map<string, RateBucket>();

export function resetClientErrorRateLimitForTests(): void {
  ipBuckets.clear();
}

export function checkClientIpRateLimit(
  clientIp: string,
  nowMs: number,
  limit = CLIENT_ERROR_RATE_LIMIT_PER_MIN,
): { allowed: boolean; retryAfterSec: number } {
  const key = clientIp || "unknown";
  const cutoff = nowMs - RATE_WINDOW_MS;
  const bucket = ipBuckets.get(key) || { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] ?? nowMs;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_WINDOW_MS - nowMs) / 1000));
    ipBuckets.set(key, bucket);
    return { allowed: false, retryAfterSec };
  }

  bucket.timestamps.push(nowMs);
  ipBuckets.set(key, bucket);

  if (ipBuckets.size > 2000) {
    for (const [ip, entry] of ipBuckets.entries()) {
      if (entry.timestamps.every((ts) => ts <= cutoff)) {
        ipBuckets.delete(ip);
      }
    }
  }

  return { allowed: true, retryAfterSec: 0 };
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

function sanitizeRoute(rawRoute: unknown): string | null {
  if (typeof rawRoute !== "string") return null;
  const trimmed = rawRoute.trim();
  if (!trimmed) return null;
  // Supprime toute query string et fragment pour ne jamais stocker de token d'URL
  const pathOnly = trimmed.split("?")[0].split("#")[0];
  return stripPiiFromText(pathOnly).slice(0, 200) || null;
}

export interface HandleClientErrorDeps {
  supabaseUrl?: string;
  serviceKey?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export async function handleLogClientErrorRequest(
  req: Request,
  deps: HandleClientErrorDeps = {},
): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Methode non autorisee" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const nowMs = deps.now ? deps.now() : Date.now();
  const forwardedFor = req.headers.get("x-forwarded-for") || "";
  const clientIp =
    req.headers.get("cf-connecting-ip") ||
    forwardedFor.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";

  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredSize = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredSize) && declaredSize > MAX_CLIENT_ERROR_BYTES) {
      return new Response(JSON.stringify({ error: "Payload trop volumineux" }), {
        status: 413,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  const rate = checkClientIpRateLimit(clientIp, nowMs);
  if (!rate.allowed) {
    return new Response(JSON.stringify({ error: "Trop de requetes" }), {
      status: 429,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Retry-After": String(rate.retryAfterSec),
      },
    });
  }

  const rawText = await req.text();
  const byteSize = new TextEncoder().encode(rawText).length;
  if (byteSize > MAX_CLIENT_ERROR_BYTES) {
    return new Response(JSON.stringify({ error: "Payload trop volumineux" }), {
      status: 413,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return new Response(JSON.stringify({ error: "JSON invalide" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return new Response(JSON.stringify({ error: "JSON invalide" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
  if (!rawMessage) {
    return new Response(JSON.stringify({ error: "Champ message requis" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const rawSeverity = typeof body.severity === "string" ? body.severity.toLowerCase() : "error";
  const severity =
    rawSeverity === "critical" || rawSeverity === "warning" || rawSeverity === "info"
      ? rawSeverity
      : "error";

  const route = sanitizeRoute(body.route);
  const message = stripPiiFromText(rawMessage).slice(0, 1000);

  // Ne conserve strictement aucune valeur de formulaire, email, token ni header
  const safeDetails = stripPiiFromClientPayload({
    kind: typeof body.kind === "string" ? body.kind.slice(0, 60) : "runtime",
    stack: typeof body.stack === "string" ? body.stack.split("\n").slice(0, 8).join("\n").slice(0, 1500) : null,
    componentStack:
      typeof body.componentStack === "string"
        ? body.componentStack.split("\n").slice(0, 6).join("\n").slice(0, 800)
        : null,
    userAgent:
      typeof body.userAgent === "string"
        ? body.userAgent.slice(0, 200)
        : (req.headers.get("user-agent") || "").slice(0, 200) || null,
    release: typeof body.release === "string" ? body.release.slice(0, 40) : null,
  });

  const fingerprint = computeErrorFingerprint({
    source: "browser",
    route,
    message,
  });

  const supabaseUrl = (deps.supabaseUrl ?? readEnv("SUPABASE_URL")).replace(/\/+$/, "");
  const serviceKey = deps.serviceKey ?? readEnv("SUPABASE_SERVICE_ROLE_KEY");
  const fetchFn = deps.fetchImpl ?? globalThis.fetch;

  if (!supabaseUrl || !serviceKey) {
    return new Response(JSON.stringify({ error: "Service non configure" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const rpcRes = await fetchFn(`${supabaseUrl}/rest/v1/rpc/record_app_error`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        p_source: "browser",
        p_severity: severity,
        p_message: message,
        p_details: safeDetails,
        p_company_id: null,
        p_user_id: null,
        p_function_name: null,
        p_route: route,
        p_fingerprint: fingerprint,
      }),
    });

    if (!rpcRes.ok) {
      return new Response(JSON.stringify({ error: "Echec enregistrement" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ accepted: true, fingerprint }), {
      status: 202,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch {
    return new Response(JSON.stringify({ error: "Echec reseau" }), {
      status: 502,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}
