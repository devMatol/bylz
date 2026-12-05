import {
  callFactPulseApi,
  factpulseFetchWithAuth,
  isMatthiasLegacyCompany,
  redactFactPulseSecrets,
  resolveCompanyFactPulseClientUid,
} from "./factpulse-client.ts";

export type FactPulseConnectionStatus =
  | "not_started"
  | "client_created"
  | "pa_connected"
  | "directory_active"
  | "error";

export interface OnboardingCompanyRecord {
  id: string;
  user_id: string;
  legal_name?: string | null;
  commercial_name?: string | null;
  siren?: string | null;
  siret?: string | null;
  factpulse_client_uid?: string | null;
  factpulse_connection_status?: FactPulseConnectionStatus | null;
  factpulse_platform?: string | null;
  factpulse_last_checked_at?: string | null;
  factpulse_last_error?: string | null;
}

export interface DirectoryCheckResult {
  checked: boolean;
  active: boolean;
  status: string | null;
  platformType: string | null;
  platformLabel: string | null;
  addressingIdentifier: string | null;
  routingIdentifier: string | null;
  routingCodeName: string | null;
}

export interface OnboardingDeps {
  adminClient: any;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  env?: Record<string, string | undefined>;
  checkOperator?: (req: Request) => Promise<{ allowed: boolean; userId: string | null }>;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

function readEnv(key: string, overrideEnv?: Record<string, string | undefined>): string {
  if (overrideEnv && key in overrideEnv) {
    return (overrideEnv[key] || "").trim();
  }
  const denoEnv = (
    globalThis as unknown as { Deno?: { env?: { get?: (k: string) => string | undefined } } }
  ).Deno?.env;
  if (denoEnv && typeof denoEnv.get === "function") {
    return (denoEnv.get(key) || "").trim();
  }
  const nodeEnv = (
    globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env;
  if (nodeEnv) {
    return (nodeEnv[key] || "").trim();
  }
  return "";
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function sanitizeSiret(value?: string | null): string {
  return (value || "").replace(/\D+/g, "");
}

function sanitizeSiren(siren?: string | null, siret?: string | null): string {
  const s = (siren || "").replace(/\D+/g, "");
  if (s.length >= 9) return s.slice(0, 9);
  const st = (siret || "").replace(/\D+/g, "");
  return st.length >= 9 ? st.slice(0, 9) : "";
}

function mapPlatformTypeLabel(platformType?: string | null): string | null {
  if (!platformType) return null;
  const up = platformType.toUpperCase();
  if (up === "WK") return "Plateforme Agréée (PA)";
  if (up === "DFH") return "Portail Public de Facturation (PPF)";
  return platformType;
}

function validateReturnUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function checkCompanyDirectoryStatus(options: {
  siren: string;
  clientUid: string;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}): Promise<DirectoryCheckResult> {
  const empty: DirectoryCheckResult = {
    checked: false,
    active: false,
    status: null,
    platformType: null,
    platformLabel: null,
    addressingIdentifier: null,
    routingIdentifier: null,
    routingCodeName: null,
  };
  if (!options.siren || !/^\d{9}$/.test(options.siren) || !options.clientUid) {
    return empty;
  }

  // 1) Recherche des lignes d'annuaire par SIREN (POST /afnor/directory/v1/directory-line/search)
  try {
    const searchRes = await factpulseFetchWithAuth(
      "/afnor/directory/v1/directory-line/search",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          filters: {
            siren: { op: "strict", value: options.siren },
          },
          include: ["siren", "siret", "routingCode"],
          limit: 10,
        }),
      },
      {
        clientUid: options.clientUid,
        strictClientUid: true,
        fetchImpl: options.fetchImpl,
        env: options.env,
      }
    );

    if (searchRes.ok) {
      const data = await searchRes.json().catch(() => ({}));
      const results = Array.isArray(data?.results) ? data.results : [];
      const activeLine =
        results.find(
          (line: Record<string, unknown>) =>
            String(line?.directoryLineStatus || "").toLowerCase() === "enabled"
        ) || results[0];

      if (activeLine) {
        const lineStatus = String(activeLine.directoryLineStatus || "");
        const pType = typeof activeLine.platformType === "string" ? activeLine.platformType : null;
        const rc = (activeLine.routingCode || {}) as Record<string, unknown>;
        return {
          checked: true,
          active: lineStatus.toLowerCase() === "enabled",
          status: lineStatus || null,
          platformType: pType,
          platformLabel: mapPlatformTypeLabel(pType),
          addressingIdentifier:
            typeof activeLine.addressingIdentifier === "string" ? activeLine.addressingIdentifier : null,
          routingIdentifier:
            typeof activeLine.routingIdentifier === "string" ? activeLine.routingIdentifier : null,
          routingCodeName: typeof rc.routingCodeName === "string" ? rc.routingCodeName : null,
        };
      }
      return { ...empty, checked: true };
    }
    if (searchRes.status === 404) {
      return { ...empty, checked: true };
    }
  } catch {
    // Repli sur GET siren/code-insee ci-dessous
  }

  // 2) Repli GET /afnor/directory/v1/siren/code-insee:{siren}
  try {
    const getRes = await factpulseFetchWithAuth(
      `/afnor/directory/v1/siren/code-insee:${encodeURIComponent(options.siren)}`,
      { method: "GET", headers: { Accept: "application/json" } },
      {
        clientUid: options.clientUid,
        strictClientUid: true,
        fetchImpl: options.fetchImpl,
        env: options.env,
      }
    );
    if (getRes.status === 404) {
      return { ...empty, checked: true };
    }
    if (getRes.ok) {
      const unit = await getRes.json().catch(() => ({}));
      const adminStatus = String(unit?.administrativeStatus || "");
      return {
        checked: true,
        active: adminStatus.toLowerCase() === "active" || adminStatus.toLowerCase() === "enabled",
        status: adminStatus || null,
        platformType: null,
        platformLabel: null,
        addressingIdentifier: null,
        routingIdentifier: null,
        routingCodeName: null,
      };
    }
  } catch {
    // Ignorer si annuaire temporairement indisponible
  }

  return empty;
}

export async function refreshSingleCompanyFactPulseStatus(
  company: OnboardingCompanyRecord,
  deps: OnboardingDeps
): Promise<{
  company: OnboardingCompanyRecord;
  superpdp: Record<string, unknown> | null;
  directory: DirectoryCheckResult;
}> {
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();
  const defaultGlobalUid = readEnv("FACTPULSE_CLIENT_UID", deps.env);
  const legacyIds = readEnv("FACTPULSE_LEGACY_COMPANY_IDS", deps.env);
  const clientUid = resolveCompanyFactPulseClientUid(company, defaultGlobalUid, legacyIds);

  const emptyDirectory: DirectoryCheckResult = {
    checked: false,
    active: false,
    status: null,
    platformType: null,
    platformLabel: null,
    addressingIdentifier: null,
    routingIdentifier: null,
    routingCodeName: null,
  };

  if (!clientUid) {
    const patch = {
      factpulse_connection_status: "not_started" as FactPulseConnectionStatus,
      factpulse_platform: null,
      factpulse_last_checked_at: nowIso,
      factpulse_last_error: null,
    };
    await deps.adminClient.from("companies").update(patch).eq("id", company.id);
    return {
      company: { ...company, ...patch },
      superpdp: null,
      directory: emptyDirectory,
    };
  }

  let nextStatus: FactPulseConnectionStatus = "client_created";
  let nextPlatform: string | null = company.factpulse_platform || null;
  let lastError: string | null = null;
  let superpdpData: Record<string, unknown> | null = null;
  let directory = emptyDirectory;

  try {
    superpdpData = await callFactPulseApi(
      `/clients/${encodeURIComponent(clientUid)}/superpdp/status`,
      "GET",
      undefined,
      {
        clientUid,
        strictClientUid: true,
        fetchImpl: deps.fetchImpl,
        env: deps.env,
      }
    );
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : "Erreur vérification SuperPDP";
    lastError = redactFactPulseSecrets(rawMsg, undefined, deps.env).slice(0, 500);
  }

  let pdpConfigData: Record<string, unknown> | null = null;
  const superpdpConnected = superpdpData?.connected === true;
  if (!superpdpConnected) {
    try {
      pdpConfigData = await callFactPulseApi(
        `/clients/${encodeURIComponent(clientUid)}/pdp-config`,
        "GET",
        undefined,
        {
          clientUid,
          strictClientUid: true,
          fetchImpl: deps.fetchImpl,
          env: deps.env,
        }
      );
    } catch {
      // Non bloquant
    }
  }

  const customPdpActive =
    pdpConfigData?.isConfigured === true && pdpConfigData?.isActive === true;

  if (superpdpConnected) {
    nextPlatform = "superpdp";
    nextStatus = "pa_connected";
    lastError = null;
  } else if (customPdpActive) {
    nextPlatform = "custom_pdp";
    nextStatus = "pa_connected";
    lastError = null;
  } else if (typeof superpdpData?.lastError === "string" && superpdpData.lastError.trim()) {
    nextStatus = "error";
    lastError = redactFactPulseSecrets(superpdpData.lastError, undefined, deps.env).slice(0, 500);
  } else if (lastError) {
    nextStatus = "error";
  }

  if (nextStatus === "pa_connected") {
    const siren = sanitizeSiren(company.siren, company.siret);
    if (siren) {
      directory = await checkCompanyDirectoryStatus({
        siren,
        clientUid,
        fetchImpl: deps.fetchImpl,
        env: deps.env,
      });
      if (directory.active) {
        nextStatus = "directory_active";
      }
    }
  }

  const patch = {
    factpulse_connection_status: nextStatus,
    factpulse_platform: nextPlatform,
    factpulse_last_checked_at: nowIso,
    factpulse_last_error: lastError,
  };

  await deps.adminClient.from("companies").update(patch).eq("id", company.id);

  return {
    company: { ...company, ...patch },
    superpdp: superpdpData,
    directory,
  };
}

export async function handleFactPulseOnboardingRequest(
  req: Request,
  deps: OnboardingDeps
): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Méthode non autorisée." }, 405);
  }

  const body = await req.json().catch(() => ({}));
  const action = typeof body?.action === "string" ? body.action.trim() : "";

  if (!["create_client", "get_connect_url", "refresh_status", "refresh_all_cron"].includes(action)) {
    return jsonResponse({ success: false, error: "Action FactPulse invalide." }, 400);
  }

  // Action cron ou opérateur : rafraîchir le statut de toutes les entreprises engagées
  if (action === "refresh_all_cron") {
    if (!deps.checkOperator) {
      return jsonResponse({ success: false, error: "Contrôle opérateur indisponible." }, 500);
    }
    const op = await deps.checkOperator(req);
    if (!op.allowed) {
      return jsonResponse({ success: false, error: "Non autorisé." }, 401);
    }

    const { data: companies, error: listErr } = await deps.adminClient
      .from("companies")
      .select(
        "id, user_id, legal_name, commercial_name, siren, siret, factpulse_client_uid, factpulse_connection_status, factpulse_platform, factpulse_last_checked_at, factpulse_last_error"
      )
      .in("factpulse_connection_status", ["client_created", "pa_connected", "directory_active", "error"]);

    if (listErr) {
      return jsonResponse({ success: false, error: listErr.message || "Erreur lecture entreprises." }, 500);
    }

    let updated = 0;
    let errorsCount = 0;
    for (const comp of (companies || []) as OnboardingCompanyRecord[]) {
      try {
        await refreshSingleCompanyFactPulseStatus(comp, deps);
        updated++;
      } catch {
        errorsCount++;
      }
    }

    return jsonResponse({
      success: true,
      processed: (companies || []).length,
      updated,
      errors_count: errorsCount,
    });
  }

  // Actions utilisateur authentifié
  const authHeader = req.headers.get("Authorization") || "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!jwt) {
    return jsonResponse({ success: false, error: "Authentification requise." }, 401);
  }

  const { data: userData, error: userErr } = await deps.adminClient.auth.getUser(jwt);
  const authUser = userData?.user;
  if (userErr || !authUser) {
    return jsonResponse({ success: false, error: "Session invalide." }, 401);
  }

  const requestedCompanyId = typeof body?.company_id === "string" ? body.company_id.trim() : "";
  if (!requestedCompanyId) {
    return jsonResponse({ success: false, error: "Paramètre company_id requis." }, 400);
  }

  const { data: company, error: compErr } = await deps.adminClient
    .from("companies")
    .select(
      "id, user_id, legal_name, commercial_name, siren, siret, factpulse_client_uid, factpulse_connection_status, factpulse_platform, factpulse_last_checked_at, factpulse_last_error"
    )
    .eq("id", requestedCompanyId)
    .maybeSingle();

  if (compErr || !company) {
    return jsonResponse({ success: false, error: "Entreprise introuvable." }, 404);
  }

  // Contrôle strict d'appartenance (seul le propriétaire de l'entreprise est autorisé)
  if (company.user_id !== authUser.id) {
    return jsonResponse(
      { success: false, error: "Accès refusé : vous n'êtes pas propriétaire de cette entreprise." },
      403
    );
  }

  const typedCompany = company as OnboardingCompanyRecord;
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();
  const defaultGlobalUid = readEnv("FACTPULSE_CLIENT_UID", deps.env);
  const legacyIds = readEnv("FACTPULSE_LEGACY_COMPANY_IDS", deps.env);

  if (action === "create_client") {
    // Idempotence stricte : si l'entreprise a déjà un client_uid, on le réutilise
    const existingOwnUid = (typedCompany.factpulse_client_uid || "").trim();
    if (existingOwnUid) {
      return jsonResponse({
        success: true,
        reused: true,
        company: typedCompany,
      });
    }

    // Compatibilité entreprise historique de Matthias : raccorde sans dupliquer sur FactPulse
    if (isMatthiasLegacyCompany(typedCompany, legacyIds) && defaultGlobalUid) {
      const patch = {
        factpulse_client_uid: defaultGlobalUid,
        factpulse_connection_status:
          typedCompany.factpulse_connection_status &&
          typedCompany.factpulse_connection_status !== "not_started"
            ? typedCompany.factpulse_connection_status
            : ("client_created" as FactPulseConnectionStatus),
        factpulse_last_checked_at: nowIso,
        factpulse_last_error: null,
      };
      await deps.adminClient.from("companies").update(patch).eq("id", typedCompany.id);
      return jsonResponse({
        success: true,
        reused: true,
        company: { ...typedCompany, ...patch },
      });
    }

    const cleanSiret = sanitizeSiret(typedCompany.siret);
    const clientName = (typedCompany.commercial_name || typedCompany.legal_name || "Entreprise Bylz")
      .trim()
      .slice(0, 255);

    const payload: Record<string, unknown> = {
      name: clientName,
      description: `Entreprise Bylz (${typedCompany.id})`,
    };
    if (/^\d{14}$/.test(cleanSiret)) {
      payload.siret = cleanSiret;
    }

    try {
      const created = await callFactPulseApi("/clients", "POST", payload, {
        accountLevel: true,
        fetchImpl: deps.fetchImpl,
        env: deps.env,
      });

      const newUid = typeof created?.uid === "string" ? created.uid.trim() : "";
      if (!newUid) {
        throw new Error("FactPulse n'a pas renvoyé d'identifiant client (uid).");
      }

      const patch = {
        factpulse_client_uid: newUid,
        factpulse_connection_status: "client_created" as FactPulseConnectionStatus,
        factpulse_last_checked_at: nowIso,
        factpulse_last_error: null,
      };
      await deps.adminClient.from("companies").update(patch).eq("id", typedCompany.id);

      return jsonResponse({
        success: true,
        reused: false,
        company: { ...typedCompany, ...patch },
      });
    } catch (err: unknown) {
      const msg = redactFactPulseSecrets(
        err instanceof Error ? err.message : "Erreur lors de la création de l'espace FactPulse.",
        undefined,
        deps.env
      ).slice(0, 500);
      await deps.adminClient
        .from("companies")
        .update({
          factpulse_connection_status: "error",
          factpulse_last_checked_at: nowIso,
          factpulse_last_error: msg,
        })
        .eq("id", typedCompany.id);
      return jsonResponse({ success: false, error: msg }, 502);
    }
  }

  if (action === "get_connect_url") {
    const clientUid = resolveCompanyFactPulseClientUid(typedCompany, defaultGlobalUid, legacyIds);
    if (!clientUid) {
      return jsonResponse(
        {
          success: false,
          error_code: "client_uid_missing",
          error: "Créez d'abord votre espace de réception FactPulse (étape 1).",
        },
        400
      );
    }

    const modeSandbox = body?.mode_sandbox === true;
    const safeReturnUrl = validateReturnUrl(body?.return_url);
    const params = new URLSearchParams({
      modeSandbox: modeSandbox ? "true" : "false",
    });
    if (safeReturnUrl) {
      params.set("returnUrl", safeReturnUrl);
    }

    try {
      const res = await callFactPulseApi(
        `/clients/${encodeURIComponent(clientUid)}/superpdp/connect-url?${params.toString()}`,
        "POST",
        undefined,
        {
          clientUid,
          strictClientUid: true,
          fetchImpl: deps.fetchImpl,
          env: deps.env,
        }
      );

      const authorizeUrl = typeof res?.authorizeUrl === "string" ? res.authorizeUrl : "";
      if (!authorizeUrl) {
        throw new Error("Lien d'autorisation SuperPDP indisponible.");
      }

      return jsonResponse({
        success: true,
        authorize_url: authorizeUrl,
        client_uid: clientUid,
      });
    } catch (err: unknown) {
      const msg = redactFactPulseSecrets(
        err instanceof Error ? err.message : "Impossible d'obtenir le lien SuperPDP.",
        undefined,
        deps.env
      ).slice(0, 500);
      return jsonResponse({ success: false, error: msg }, 502);
    }
  }

  // action === "refresh_status"
  const refreshed = await refreshSingleCompanyFactPulseStatus(typedCompany, deps);
  return jsonResponse({
    success: true,
    company: refreshed.company,
    superpdp: refreshed.superpdp,
    directory: refreshed.directory,
  });
}
