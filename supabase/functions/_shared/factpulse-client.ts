export interface FactPulseConfig {
  apiToken?: string;
  username?: string;
  password?: string;
  clientUid?: string | null;
  accountLevel?: boolean;
  strictClientUid?: boolean;
  supabaseUrl?: string;
  supabaseServiceKey?: string;
  authUrl?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  env?: Record<string, string | undefined>;
}

export const MATTHIAS_LEGACY_COMPANY_SIREN = "100828953";

export function isMatthiasLegacyCompany(company: {
  id?: string | null;
  siren?: string | null;
  siret?: string | null;
} | null | undefined, legacyCompanyIds?: string | null): boolean {
  if (!company) return false;
  const sirenDigits = (company.siren || "").replace(/\D+/g, "");
  const siretDigits = (company.siret || "").replace(/\D+/g, "");
  if (sirenDigits === MATTHIAS_LEGACY_COMPANY_SIREN || siretDigits.startsWith(MATTHIAS_LEGACY_COMPANY_SIREN)) {
    return true;
  }
  if (legacyCompanyIds && company.id) {
    const ids = legacyCompanyIds
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    if (ids.includes(company.id)) return true;
  }
  return false;
}

/**
 * Résout le client_uid FactPulse d'une entreprise :
 * - Priorité au factpulse_client_uid propre à l'entreprise.
 * - Repli sur FACTPULSE_CLIENT_UID global UNIQUEMENT pour l'entreprise historique de Matthias.
 */
export function resolveCompanyFactPulseClientUid(
  company: {
    id?: string | null;
    siren?: string | null;
    siret?: string | null;
    factpulse_client_uid?: string | null;
  } | null | undefined,
  defaultGlobalClientUid?: string | null,
  legacyCompanyIds?: string | null
): string | null {
  const own = (company?.factpulse_client_uid || "").trim();
  if (own) return own;
  if (isMatthiasLegacyCompany(company, legacyCompanyIds)) {
    const fallback = (defaultGlobalClientUid || "").trim();
    return fallback || null;
  }
  return null;
}

const DEFAULT_FACTPULSE_BASE_URL = "https://factpulse.fr/api/v1";
// Documentation officielle FactPulse : https://factpulse.fr/api/facturation/documentation
// Endpoint d'authentification JWT par identifiants : POST https://factpulse.fr/api/token/
export const FACTPULSE_TOKEN_ENDPOINT = "https://factpulse.fr/api/token/";
const DEFAULT_TOKEN_TTL_MS = 25 * 60 * 1000;
const EXPIRY_SAFETY_MARGIN_MS = 30 * 1000;

interface CachedTokenEntry {
  token: string;
  expiresAtMs: number;
}

const tokenCache = new Map<string, CachedTokenEntry>();
const rejectedStaticTokens = new Set<string>();

function readEnv(key: string, overrideEnv?: Record<string, string | undefined>): string {
  if (overrideEnv && key in overrideEnv) {
    return (overrideEnv[key] || "").trim();
  }
  const denoEnv = (globalThis as unknown as { Deno?: { env?: { get?: (k: string) => string | undefined } } }).Deno?.env;
  if (denoEnv && typeof denoEnv.get === "function") {
    return (denoEnv.get(key) || "").trim();
  }
  const nodeEnv = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (nodeEnv) {
    return (nodeEnv[key] || "").trim();
  }
  return "";
}

export function resetFactPulseAuthCacheForTests(): void {
  tokenCache.clear();
  rejectedStaticTokens.clear();
}

export function getFactPulseCachedTokenForTests(clientUid?: string | null): CachedTokenEntry | null {
  const key = (clientUid || "").trim() || "__default__";
  return tokenCache.get(key) ?? null;
}

export function parseJwtExpirationMs(token: string): number | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const jsonStr = atob(padded);
    const payload = JSON.parse(jsonStr) as { exp?: unknown };
    if (typeof payload?.exp === "number" && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
  } catch {
    return null;
  }
  return null;
}

export function redactFactPulseSecrets(
  input: string,
  extraSecrets?: Array<string | null | undefined>,
  overrideEnv?: Record<string, string | undefined>
): string {
  if (!input) return "";
  let out = String(input);

  out = out.replace(/Authorization\s*:\s*Bearer\s+[^\s"',;]+/gi, "Authorization: Bearer [REDACTED]");
  out = out.replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]");
  out = out.replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g, "[JWT_REDACTED]");
  out = out.replace(/("(?:access|access_token|refresh|refresh_token|password|token)"\s*:\s*")[^"]*(")/gi, "$1[REDACTED]$2");

  const candidates = new Set<string>();
  const envSecretKeys = [
    "FACTPULSE_API_TOKEN",
    "FACTPULSE_PASSWORD",
    "CRON_SECRET",
    "SUPABASE_SERVICE_ROLE_KEY",
  ];
  for (const k of envSecretKeys) {
    const val = readEnv(k, overrideEnv);
    if (val.length >= 6) candidates.add(val);
  }
  for (const entry of tokenCache.values()) {
    if (entry.token.length >= 6) candidates.add(entry.token);
  }
  if (Array.isArray(extraSecrets)) {
    for (const s of extraSecrets) {
      if (typeof s === "string" && s.trim().length >= 6) {
        candidates.add(s.trim());
      }
    }
  }

  for (const secret of candidates) {
    if (out.includes(secret)) {
      out = out.split(secret).join("[REDACTED]");
    }
  }

  return out;
}

async function persistFactPulseStatus(options: {
  tokenValid: boolean;
  lastError: string | null;
  accessToken?: string;
  config?: Partial<FactPulseConfig>;
  fetchImpl: typeof fetch;
}): Promise<void> {
  const supabaseUrl = options.config?.supabaseUrl ?? readEnv("SUPABASE_URL", options.config?.env);
  const serviceKey = options.config?.supabaseServiceKey ?? readEnv("SUPABASE_SERVICE_ROLE_KEY", options.config?.env);
  if (!supabaseUrl || !serviceKey) return;

  try {
    const row: Record<string, unknown> = {
      id: "default",
      token_valid: options.tokenValid,
      last_checked_at: new Date().toISOString(),
      last_error: options.lastError
        ? redactFactPulseSecrets(options.lastError, [options.accessToken], options.config?.env)
        : null,
    };
    if (options.accessToken) {
      row.access_token = options.accessToken;
    }
    await options.fetchImpl(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/factpulse_status?on_conflict=id`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates",
      },
      body: JSON.stringify(row),
    });
  } catch {
    // Journalisation de statut non bloquante
  }
}

export async function getOrRefreshFactPulseToken(
  forceRefresh = false,
  config?: Partial<FactPulseConfig>
): Promise<string> {
  const fetchImpl = config?.fetchImpl ?? fetch;
  const nowMs = (config?.now ?? Date.now)();
  const env = config?.env;

  const accountLevel = Boolean(config?.accountLevel);
  const defaultClientUid = readEnv("FACTPULSE_CLIENT_UID", env);
  const explicitClientUid = config?.clientUid !== undefined ? (config.clientUid || "").trim() : undefined;
  const requestedClientUid = accountLevel
    ? ""
    : config?.strictClientUid
      ? (explicitClientUid || "")
      : (explicitClientUid || defaultClientUid || "").trim();

  if (config?.strictClientUid && !accountLevel && !requestedClientUid) {
    const err = new Error("Aucun client_uid FactPulse n'est configuré pour cette entreprise.");
    (err as { code?: string; status?: number }).code = "client_uid_missing";
    (err as { code?: string; status?: number }).status = 412;
    throw err;
  }

  const cacheKey = accountLevel ? "__account__" : requestedClientUid || "__default__";
  const isCustomClientUid = Boolean(requestedClientUid && requestedClientUid !== defaultClientUid);

  // 1. Retourne le jeton en cache mémoire s'il n'est pas expiré (et pas de rafraîchissement forcé)
  const cached = tokenCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAtMs - EXPIRY_SAFETY_MARGIN_MS > nowMs) {
    return cached.token;
  }

  // 2. Utilise FACTPULSE_API_TOKEN s'il est configuré, non rejeté par 401, non accountLevel et non personnalisé par clientUid
  const envToken = (config?.apiToken ?? readEnv("FACTPULSE_API_TOKEN", env)).trim();
  if (!forceRefresh && !accountLevel && !isCustomClientUid && envToken !== "" && !rejectedStaticTokens.has(envToken)) {
    return envToken;
  }

  // 3. Repli ou rafraîchissement via l'endpoint officiel POST https://factpulse.fr/api/token/
  if (forceRefresh) {
    tokenCache.delete(cacheKey);
    if (envToken) rejectedStaticTokens.add(envToken);
  }

  const username = (
    config?.username ?? (readEnv("FACTPULSE_USERNAME", env) || readEnv("FACTPULSE_EMAIL", env))
  ).trim();
  const password = (config?.password ?? readEnv("FACTPULSE_PASSWORD", env)).trim();

  if (!username || !password) {
    const err = new Error(
      "Authentification FactPulse impossible : identifiants FACTPULSE_USERNAME/FACTPULSE_PASSWORD manquants."
    );
    (err as { code?: string; status?: number }).code = "auth_credentials_missing";
    (err as { code?: string; status?: number }).status = 401;
    throw err;
  }

  const authUrl = config?.authUrl || FACTPULSE_TOKEN_ENDPOINT;
  const authPayload: Record<string, string> = { username, password };
  if (requestedClientUid) {
    authPayload.client_uid = requestedClientUid;
  }

  let res: Response;
  try {
    res = await fetchImpl(authUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(authPayload),
    });
  } catch (networkErr: unknown) {
    const msg = redactFactPulseSecrets(
      networkErr instanceof Error ? networkErr.message : "Erreur réseau d'authentification FactPulse",
      [password],
      env
    );
    const err = new Error(`Authentification FactPulse échouée : ${msg}`);
    (err as { code?: string; status?: number }).code = "auth_network_error";
    (err as { code?: string; status?: number }).status = 502;
    throw err;
  }

  const resText = await res.text().catch(() => "");
  let resData: Record<string, unknown> = {};
  try {
    resData = resText ? (JSON.parse(resText) as Record<string, unknown>) : {};
  } catch {
    resData = {};
  }

  if (!res.ok) {
    const rawReason =
      (typeof resData?.detail === "string" && resData.detail) ||
      (typeof resData?.errorMessage === "string" && resData.errorMessage) ||
      (typeof resData?.message === "string" && resData.message) ||
      `HTTP ${res.status}`;
    const safeReason = redactFactPulseSecrets(rawReason, [password, envToken], env);
    console.error("Echec autologin FactPulse (identifiants):", `HTTP ${res.status}`, safeReason);

    await persistFactPulseStatus({
      tokenValid: false,
      lastError: `Échec authentification FactPulse (${safeReason})`,
      config,
      fetchImpl,
    });

    const err = new Error(
      `Échec d'authentification FactPulse par identifiants (HTTP ${res.status}) : ${safeReason}`
    );
    (err as { code?: string; status?: number }).code = "token_expired";
    (err as { code?: string; status?: number }).status = res.status || 401;
    throw err;
  }

  const newToken =
    (typeof resData.access_token === "string" && resData.access_token) ||
    (typeof resData.access === "string" && resData.access) ||
    (typeof resData.token === "string" && resData.token) ||
    (typeof resData.jwt === "string" && resData.jwt) ||
    "";

  if (!newToken) {
    const err = new Error("Réponse d'authentification FactPulse invalide (aucun jeton d'accès retourné).");
    (err as { code?: string; status?: number }).code = "auth_invalid_response";
    (err as { code?: string; status?: number }).status = 502;
    throw err;
  }

  const jwtExpMs = parseJwtExpirationMs(newToken);
  const expiresInSec = typeof resData.expires_in === "number" ? resData.expires_in : null;
  const expiresAtMs =
    jwtExpMs ??
    (expiresInSec && expiresInSec > 0 ? nowMs + expiresInSec * 1000 : nowMs + DEFAULT_TOKEN_TTL_MS);

  tokenCache.set(cacheKey, { token: newToken, expiresAtMs });
  console.log("Nouveau jeton FactPulse mis en cache en mémoire.");

  await persistFactPulseStatus({
    tokenValid: true,
    lastError: null,
    accessToken: newToken,
    config,
    fetchImpl,
  });

  return newToken;
}

export async function factpulseFetchWithAuth(
  endpointOrUrl: string,
  init: Omit<RequestInit, "headers"> & { headers?: Record<string, string> } = {},
  options?: Partial<FactPulseConfig> & {
    rebuildBody?: () => BodyInit | null | undefined;
  }
): Promise<Response> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const env = options?.env;
  const accountLevel = Boolean(options?.accountLevel);
  const defaultGlobalUid = readEnv("FACTPULSE_CLIENT_UID", env);
  const clientUid = accountLevel
    ? ""
    : options?.strictClientUid
      ? (options?.clientUid || "").trim()
      : (options?.clientUid ?? defaultGlobalUid).trim();

  if (options?.strictClientUid && !accountLevel && !clientUid) {
    const err = new Error("Aucun client_uid FactPulse n'est configuré pour cette entreprise.");
    (err as { code?: string; status?: number }).code = "client_uid_missing";
    (err as { code?: string; status?: number }).status = 412;
    throw err;
  }

  const baseUrl = options?.baseUrl || DEFAULT_FACTPULSE_BASE_URL;
  const url = endpointOrUrl.startsWith("http")
    ? endpointOrUrl
    : `${baseUrl}${endpointOrUrl.startsWith("/") ? "" : "/"}${endpointOrUrl}`;

  const envToken = (options?.apiToken ?? readEnv("FACTPULSE_API_TOKEN", env)).trim();
  const firstToken = await getOrRefreshFactPulseToken(false, options);

  const sendWithToken = async (authToken: string, bodyValue: BodyInit | null | undefined) => {
    const headers: Record<string, string> = {
      ...(init.headers || {}),
      Authorization: `Bearer ${authToken}`,
    };
    if (!accountLevel && clientUid) headers["X-Client-UID"] = clientUid;
    return await fetchImpl(url, {
      ...init,
      headers,
      body: bodyValue,
    });
  };

  let response = await sendWithToken(firstToken, options?.rebuildBody ? options.rebuildBody() : init.body);

  if (response.status === 401) {
    // Consommer le corps 401 pour libérer la connexion avant le repli
    await response.text().catch(() => "");
    if (firstToken && firstToken === envToken) {
      rejectedStaticTokens.add(firstToken);
    }
    console.warn("Reponse FactPulse 401 : tentative unique de repli par identifiants.");
    const freshToken = await getOrRefreshFactPulseToken(true, options);
    // Un seul rejeu avec le nouveau jeton (aucune boucle en cas de second 401)
    response = await sendWithToken(
      freshToken,
      options?.rebuildBody ? options.rebuildBody() : init.body
    );
  }

  return response;
}

export async function callFactPulseApi(
  endpoint: string,
  method: string,
  payload?: unknown,
  config?: Partial<FactPulseConfig>
) {
  const response = await factpulseFetchWithAuth(
    endpoint,
    {
      method,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
    },
    config
  );

  const text = await response.text().catch(() => "");
  let resData: Record<string, unknown> = {};
  try {
    resData = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    resData = { rawText: redactFactPulseSecrets(text, undefined, config?.env) };
  }

  if (!response.ok) {
    const rawMsg =
      (typeof resData?.error === "string" && resData.error) ||
      (typeof resData?.message === "string" && resData.message) ||
      (typeof resData?.errorMessage === "string" && resData.errorMessage) ||
      text ||
      `FactPulse API status ${response.status}`;
    const safeMsg = redactFactPulseSecrets(rawMsg, undefined, config?.env);
    const err = new Error(safeMsg);
    (err as { status?: number; data?: unknown }).status = response.status;
    (err as { status?: number; data?: unknown }).data = resData;
    throw err;
  }

  return resData;
}
