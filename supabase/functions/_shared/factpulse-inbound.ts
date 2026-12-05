/**
 * Modules partagés pour la récupération des factures fournisseurs reçues via FactPulse / AFNOR XP Z12-013.
 *
 * Endpoints officiels FactPulse (OpenAPI https://factpulse.fr/api/facturation/openapi.json) :
 * - POST /api/v1/afnor/flow/v1/flows/search (pagination par cursor/nextCursor, filtre updatedAfter, flowDirection: ["In"], flowType: ["SupplierInvoice"])
 * - GET  /api/v1/afnor/incoming-flows/{flow_id}?include_document=true (extraction IncomingInvoice JSON + documentBase64)
 * - GET  /api/v1/afnor/flow/v1/flows/{flowId}?docType=Original|ReadableView|Converted (téléchargement PDF/XML binaire)
 */
import { isFactPulseTransmissionAllowed } from "./factpulse-helpers.ts";
import { redactFactPulseSecrets, resolveCompanyFactPulseClientUid } from "./factpulse-client.ts";

export interface AfnorFlowSearchItem {
  flowId: string;
  name?: string;
  flowSyntax?: string;
  flowProfile?: string;
  flowType?: string;
  flowDirection?: string;
  processingRule?: string;
  submittedAt?: string;
  updatedAt?: string;
  acknowledgement?: { status?: string; details?: unknown[] };
}

export interface IncomingInvoicePayload {
  flowId?: string | null;
  sourceFormat?: string;
  supplierReference: string;
  documentType?: string;
  supplier: {
    name: string;
    siren?: string | null;
    siret?: string | null;
    vatNumber?: string | null;
  };
  billingSiteName?: string;
  billingSiteSiret?: string | null;
  issueDate: string;
  dueDate?: string | null;
  currency?: string;
  netAmount: string | number;
  vatAmount: string | number;
  grossAmount: string | number;
  invoiceSubject?: string | null;
  documentBase64?: string | null;
  documentContentType?: string | null;
  documentFilename?: string | null;
}

export interface InboundCompanyRecord {
  id: string;
  legal_name?: string | null;
  siren?: string | null;
  siret?: string | null;
  factpulse_client_uid?: string | null;
  factpulse_connection_status?: string | null;
  factpulse_last_inbound_sync_at?: string | null;
}

export interface InboundBatchDeps {
  adminClient: any;
  fetchImpl?: typeof fetch;
  getToken: (clientUid?: string | null, forceRefresh?: boolean) => Promise<string>;
  baseUrl?: string;
  defaultClientUid?: string | null;
  legacyCompanyIds?: string | null;
  allowProduction?: string | null;
  allowedCompanyIds?: string | null;
  triggeredBy?: string;
}

export interface FlowImportResult {
  flowId: string;
  status: "created" | "duplicate" | "ignored" | "error";
  invoiceId?: string;
  companyId?: string;
  reason?: string;
}

export interface InboundBatchSummary {
  runId?: string | null;
  status: "success" | "partial_error" | "error" | "skipped";
  companiesProcessed: number;
  invoicesFetched: number;
  invoicesCreated: number;
  invoicesSkippedDuplicate: number;
  errors: { scope: string; id?: string; message: string }[];
}

export function normalizeDigits(value?: string | null): string {
  return (value || "").replace(/\D+/g, "");
}

export function extractSirenFromValue(value?: string | null): string {
  const digits = normalizeDigits(value);
  return digits.length >= 9 ? digits.slice(0, 9) : "";
}

export function matchCompanyByRecipient(
  companies: InboundCompanyRecord[],
  billingSiteSiret?: string | null
): InboundCompanyRecord | null {
  const targetDigits = normalizeDigits(billingSiteSiret);
  const targetSiren = extractSirenFromValue(billingSiteSiret);

  if (targetDigits.length === 14) {
    const exactSiret = companies.find((c) => normalizeDigits(c.siret) === targetDigits);
    if (exactSiret) return exactSiret;
  }

  if (targetSiren.length === 9) {
    const exactSiren = companies.find(
      (c) =>
        normalizeDigits(c.siren) === targetSiren ||
        extractSirenFromValue(c.siret) === targetSiren
    );
    if (exactSiren) return exactSiren;
    return null;
  }

  // Isolation stricte : sans SIREN destinataire correspondant, aucun rattachement
  return null;
}

export function sanitizeStoragePathSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_");
}

export function decodeBase64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function extractEmbeddedInvoiceXmlFromBytes(bytes: Uint8Array): Uint8Array | null {
  try {
    const text = new TextDecoder("latin1").decode(bytes);
    const patterns = [
      /<rsm:CrossIndustryInvoice[\s\S]*?<\/rsm:CrossIndustryInvoice>/,
      /<CrossIndustryInvoice[\s\S]*?<\/CrossIndustryInvoice>/,
      /<ubl:Invoice[\s\S]*?<\/ubl:Invoice>/,
      /<Invoice[\s\S]*?<\/Invoice>/,
    ];
    for (const pat of patterns) {
      const m = text.match(pat);
      if (m && m[0]) {
        const xmlHeader = m[0].startsWith("<?xml")
          ? m[0]
          : `<?xml version="1.0" encoding="UTF-8"?>\n${m[0]}`;
        return new TextEncoder().encode(xmlHeader);
      }
    }
  } catch {
    // Non-blocking extraction fallback
  }
  return null;
}

function buildHeaders(token: string, clientUid?: string | null, accept = "application/json"): Record<string, string> {
  const h: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: accept,
    "Content-Type": "application/json",
  };
  if (clientUid) h["X-Client-UID"] = clientUid;
  return h;
}

async function fetchInboundWithTokenRetry(options: {
  fetchImpl: typeof fetch;
  url: string;
  init: Omit<RequestInit, "headers">;
  token: string;
  clientUid?: string | null;
  accept?: string;
  refreshToken?: () => Promise<string>;
}): Promise<{ res: Response; token: string }> {
  let currentToken = options.token;
  let res = await options.fetchImpl(options.url, {
    ...options.init,
    headers: buildHeaders(currentToken, options.clientUid, options.accept || "application/json"),
  });

  if (res.status === 401 && options.refreshToken) {
    await res.text().catch(() => "");
    currentToken = await options.refreshToken();
    res = await options.fetchImpl(options.url, {
      ...options.init,
      headers: buildHeaders(currentToken, options.clientUid, options.accept || "application/json"),
    });
  }

  return { res, token: currentToken };
}

export async function searchInboundFlows(options: {
  fetchImpl: typeof fetch;
  baseUrl: string;
  token: string;
  clientUid?: string | null;
  updatedAfter?: string | null;
  limit?: number;
  maxPages?: number;
  refreshToken?: () => Promise<string>;
}): Promise<AfnorFlowSearchItem[]> {
  const { fetchImpl, baseUrl, clientUid, updatedAfter, limit = 50, maxPages = 50, refreshToken } = options;
  let activeToken = options.token;
  const collected: AfnorFlowSearchItem[] = [];
  let cursor: string | undefined;
  const seenCursors = new Set<string>();

  for (let page = 0; page < maxPages; page++) {
    const where: Record<string, unknown> = {
      flowDirection: ["In"],
      flowType: ["SupplierInvoice"],
      ackStatus: "Ok",
    };
    if (updatedAfter) {
      where.updatedAfter = updatedAfter;
    }

    const body: Record<string, unknown> = { limit, where };
    if (cursor) body.cursor = cursor;

    const attempt = await fetchInboundWithTokenRetry({
      fetchImpl,
      url: `${baseUrl}/afnor/flow/v1/flows/search`,
      init: {
        method: "POST",
        body: JSON.stringify(body),
      },
      token: activeToken,
      clientUid,
      refreshToken,
    });
    activeToken = attempt.token;
    const res = attempt.res;

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(
        redactFactPulseSecrets(`FactPulse flows/search HTTP ${res.status}: ${txt.slice(0, 200)}`, [activeToken])
      );
    }

    const data = await res.json();
    const results = Array.isArray(data?.results) ? (data.results as AfnorFlowSearchItem[]) : [];
    collected.push(...results);

    const next = typeof data?.nextCursor === "string" && data.nextCursor.trim() !== ""
      ? data.nextCursor.trim()
      : undefined;

    if (!next || seenCursors.has(next)) {
      break;
    }
    seenCursors.add(next);
    cursor = next;
  }

  return collected;
}

async function fetchBinaryDoc(
  fetchImpl: typeof fetch,
  url: string,
  token: string,
  clientUid: string | null | undefined,
  accept: string,
  refreshToken?: () => Promise<string>
): Promise<{ bytes: Uint8Array; contentType: string; token: string } | null> {
  const attempt = await fetchInboundWithTokenRetry({
    fetchImpl,
    url,
    init: { method: "GET" },
    token,
    clientUid,
    accept,
    refreshToken,
  });
  const res = attempt.res;
  if (!res.ok) return null;
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("application/json")) return null;
  const buf = await res.arrayBuffer();
  if (!buf || buf.byteLength === 0) return null;
  return { bytes: new Uint8Array(buf), contentType, token: attempt.token };
}

export async function resolveUniqueInvoiceNumber(
  adminClient: any,
  companyId: string,
  supplierReference: string,
  flowId: string
): Promise<string> {
  const base = (supplierReference || `ACH-${flowId.slice(0, 8)}`).trim().slice(0, 80);
  const { data: existing } = await adminClient
    .from("invoices")
    .select("id")
    .eq("company_id", companyId)
    .eq("number", base)
    .maybeSingle();

  if (!existing) return base;
  return `${base.slice(0, 64)}-${flowId.slice(0, 8)}`;
}

export async function importSingleInboundFlow(options: {
  flowId: string;
  adminClient: any;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  token: string;
  clientUid?: string | null;
  defaultClientUid?: string | null;
  legacyCompanyIds?: string | null;
  companies: InboundCompanyRecord[];
  allowProduction?: string | null;
  allowedCompanyIds?: string | null;
  bypassAllowedCompanyIds?: boolean;
  refreshToken?: () => Promise<string>;
}): Promise<FlowImportResult> {
  const {
    flowId,
    adminClient,
    fetchImpl = fetch,
    baseUrl = "https://factpulse.fr/api/v1",
    clientUid,
    defaultClientUid = null,
    legacyCompanyIds = null,
    companies,
    allowProduction,
    allowedCompanyIds,
    bypassAllowedCompanyIds = false,
    refreshToken,
  } = options;
  let activeToken = options.token;

  // 1. Appel GET /afnor/incoming-flows/{flow_id}?include_document=true
  const detailAttempt = await fetchInboundWithTokenRetry({
    fetchImpl,
    url: `${baseUrl}/afnor/incoming-flows/${encodeURIComponent(flowId)}?include_document=true`,
    init: { method: "GET" },
    token: activeToken,
    clientUid,
    refreshToken,
  });
  activeToken = detailAttempt.token;
  const detailRes = detailAttempt.res;

  if (!detailRes.ok) {
    const txt = await detailRes.text().catch(() => "");
    return {
      flowId,
      status: "error",
      reason: redactFactPulseSecrets(
        `FactPulse incoming-flows HTTP ${detailRes.status}: ${txt.slice(0, 200)}`,
        [activeToken]
      ),
    };
  }

  const incoming = (await detailRes.json()) as IncomingInvoicePayload;

  // 2. Rattachement strict : SIREN destinataire (BT-47) ET même client FactPulse que le flux reçu
  const targetCompany = matchCompanyByRecipient(companies, incoming.billingSiteSiret);

  if (!targetCompany) {
    return {
      flowId,
      status: "ignored",
      reason: `unknown_recipient_company (billingSiteSiret=${incoming.billingSiteSiret || "null"})`,
    };
  }

  if (clientUid) {
    const expectedUid = resolveCompanyFactPulseClientUid(
      targetCompany,
      defaultClientUid,
      legacyCompanyIds
    );
    if (!expectedUid || expectedUid !== clientUid) {
      return {
        flowId,
        status: "ignored",
        companyId: targetCompany.id,
        reason: "client_uid_mismatch",
      };
    }
  }

  // 3. Garde-fou général (interrupteur FACTPULSE_ALLOW_PRODUCTION)
  const allowedCheck = isFactPulseTransmissionAllowed(
    allowProduction,
    targetCompany.id,
    bypassAllowedCompanyIds ? null : allowedCompanyIds
  );
  if (!allowedCheck.allowed) {
    return {
      flowId,
      status: "ignored",
      companyId: targetCompany.id,
      reason: allowedCheck.errorCode || "company_not_allowed",
    };
  }

  // 4. Vérification idempotente avant écriture / stockage
  const { data: already } = await adminClient
    .from("invoices")
    .select("id")
    .eq("company_id", targetCompany.id)
    .eq("factpulse_ref", flowId)
    .maybeSingle();

  if (already?.id) {
    return {
      flowId,
      status: "duplicate",
      invoiceId: already.id,
      companyId: targetCompany.id,
    };
  }

  // 5. Récupération PDF + XML (documentBase64 + repli /afnor/flow/v1/flows/{flowId}?docType=...)
  let pdfBytes: Uint8Array | null = null;
  let xmlBytes: Uint8Array | null = null;

  if (incoming.documentBase64) {
    const rawBytes = decodeBase64ToBytes(incoming.documentBase64);
    const mime = (incoming.documentContentType || "").toLowerCase();
    const looksLikePdf = mime.includes("pdf") || (rawBytes[0] === 0x25 && rawBytes[1] === 0x50);
    if (looksLikePdf) {
      pdfBytes = rawBytes;
      xmlBytes = extractEmbeddedInvoiceXmlFromBytes(rawBytes);
    } else {
      xmlBytes = rawBytes;
    }
  }

  if (!pdfBytes && !xmlBytes) {
    const orig = await fetchBinaryDoc(
      fetchImpl,
      `${baseUrl}/afnor/flow/v1/flows/${encodeURIComponent(flowId)}?docType=Original`,
      activeToken,
      clientUid,
      "application/pdf, application/xml",
      refreshToken
    );
    if (orig) {
      activeToken = orig.token;
      if (orig.contentType.includes("pdf") || (orig.bytes[0] === 0x25 && orig.bytes[1] === 0x50)) {
        pdfBytes = orig.bytes;
        xmlBytes = extractEmbeddedInvoiceXmlFromBytes(orig.bytes);
      } else {
        xmlBytes = orig.bytes;
      }
    }
  }

  if (!pdfBytes) {
    const readable = await fetchBinaryDoc(
      fetchImpl,
      `${baseUrl}/afnor/flow/v1/flows/${encodeURIComponent(flowId)}?docType=ReadableView`,
      activeToken,
      clientUid,
      "application/pdf",
      refreshToken
    );
    if (readable) {
      activeToken = readable.token;
      pdfBytes = readable.bytes;
    }
  }

  const safeFlow = sanitizeStoragePathSegment(flowId);
  let pdfStoragePath: string | null = null;
  let xmlStoragePath: string | null = null;

  if (pdfBytes && adminClient.storage) {
    const path = `${targetCompany.id}/facturx-in/${safeFlow}.pdf`;
    const { error: upErr } = await adminClient.storage
      .from("documents")
      .upload(path, pdfBytes, { contentType: "application/pdf", upsert: true });
    if (!upErr) pdfStoragePath = path;
  }

  if (xmlBytes && adminClient.storage) {
    const path = `${targetCompany.id}/facturx-in/${safeFlow}.xml`;
    const { error: upErr } = await adminClient.storage
      .from("documents")
      .upload(path, xmlBytes, { contentType: "application/xml", upsert: true });
    if (!upErr) xmlStoragePath = path;
  }

  // 6. Préparation montants et dates de la facture d'achat
  const totalHt = Number(incoming.netAmount || 0);
  const totalVat = Number(incoming.vatAmount || 0);
  const totalTtc = Number(incoming.grossAmount || 0);
  const issueDate = incoming.issueDate || new Date().toISOString().slice(0, 10);
  const dueDate = incoming.dueDate || issueDate;
  const resolvedNumber = await resolveUniqueInvoiceNumber(
    adminClient,
    targetCompany.id,
    incoming.supplierReference,
    flowId
  );

  const insertPayload = {
    company_id: targetCompany.id,
    client_id: null,
    number: resolvedNumber,
    type: "purchase",
    status: "pending",
    pa_status: "received",
    pa_lifecycle_code: 202,
    pa_status_updated_at: new Date().toISOString(),
    factpulse_ref: flowId,
    facturx_pdf_url: pdfStoragePath,
    facturx_xml_url: xmlStoragePath,
    source_format: incoming.sourceFormat || "Factur-X",
    supplier_name: incoming.supplier?.name || "Fournisseur",
    supplier_siren: extractSirenFromValue(incoming.supplier?.siren || incoming.supplier?.siret) || null,
    supplier_siret: normalizeDigits(incoming.supplier?.siret) || null,
    supplier_vat_number: incoming.supplier?.vatNumber || null,
    issue_date: issueDate,
    due_date: dueDate,
    payment_terms: "30d",
    total_ht: Number.isFinite(totalHt) ? totalHt : 0,
    total_vat: Number.isFinite(totalVat) ? totalVat : 0,
    total_ttc: Number.isFinite(totalTtc) ? totalTtc : 0,
    note: incoming.invoiceSubject || null,
  };

  const { data: created, error: insErr } = await adminClient
    .from("invoices")
    .insert(insertPayload)
    .select("id")
    .single();

  if (insErr) {
    if (insErr.code === "23505" || String(insErr.message || "").includes("duplicate key")) {
      return {
        flowId,
        status: "duplicate",
        companyId: targetCompany.id,
      };
    }
    return {
      flowId,
      status: "error",
      companyId: targetCompany.id,
      reason: insErr.message || "Erreur insertion facture reçue",
    };
  }

  return {
    flowId,
    status: "created",
    invoiceId: created?.id,
    companyId: targetCompany.id,
  };
}

export async function runInboundInvoiceBatch(deps: InboundBatchDeps): Promise<InboundBatchSummary> {
  const {
    adminClient,
    fetchImpl = fetch,
    getToken,
    baseUrl = "https://factpulse.fr/api/v1",
    defaultClientUid = null,
    legacyCompanyIds = null,
    allowProduction,
    allowedCompanyIds,
    triggeredBy = "cron",
  } = deps;

  const startedAt = new Date().toISOString();
  let runId: string | null = null;

  try {
    const { data: runRow } = await adminClient
      .from("pa_inbound_runs")
      .insert({ started_at: startedAt, status: "running", triggered_by: triggeredBy })
      .select("id")
      .single();
    runId = runRow?.id ?? null;
  } catch {
    // Non-blocking audit log insert
  }

  const finishRun = async (summary: InboundBatchSummary): Promise<InboundBatchSummary> => {
    if (runId) {
      try {
        await adminClient
          .from("pa_inbound_runs")
          .update({
            finished_at: new Date().toISOString(),
            status: summary.status,
            companies_processed: summary.companiesProcessed,
            invoices_fetched: summary.invoicesFetched,
            invoices_created: summary.invoicesCreated,
            invoices_skipped_duplicate: summary.invoicesSkippedDuplicate,
            errors: summary.errors,
          })
          .eq("id", runId);
      } catch {
        // Non-blocking audit log update
      }
    }
    return { ...summary, runId };
  };

  // Garde-fou fail-closed strict : aucun appel FactPulse tant que FACTPULSE_ALLOW_PRODUCTION !== 'true'
  if (allowProduction !== "true") {
    return await finishRun({
      runId,
      status: "skipped",
      companiesProcessed: 0,
      invoicesFetched: 0,
      invoicesCreated: 0,
      invoicesSkippedDuplicate: 0,
      errors: [{ scope: "global", message: "FACTPULSE_ALLOW_PRODUCTION !== 'true'" }],
    });
  }

  const { data: rawCompanies, error: compErr } = await adminClient
    .from("companies")
    .select("id, legal_name, siren, siret, factpulse_client_uid, factpulse_connection_status, factpulse_last_inbound_sync_at");

  if (compErr) {
    return await finishRun({
      runId,
      status: "error",
      companiesProcessed: 0,
      invoicesFetched: 0,
      invoicesCreated: 0,
      invoicesSkippedDuplicate: 0,
      errors: [{ scope: "companies", message: compErr.message || "Erreur lecture entreprises" }],
    });
  }

  const allCompanies = (rawCompanies || []) as InboundCompanyRecord[];
  const allowedList = (allowedCompanyIds || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const eligibleCompanies = allCompanies.filter((c) => {
    const hasSiren = extractSirenFromValue(c.siren || c.siret).length === 9;
    if (!hasSiren) return false;
    const statusOk =
      c.factpulse_connection_status === "pa_connected" ||
      c.factpulse_connection_status === "directory_active";
    if (!statusOk) return false;
    if (allowedList.length > 0 && !allowedList.includes(c.id)) return false;
    const resolvedUid = resolveCompanyFactPulseClientUid(c, defaultClientUid, legacyCompanyIds);
    return Boolean(resolvedUid);
  });

  if (eligibleCompanies.length === 0) {
    return await finishRun({
      runId,
      status: "success",
      companiesProcessed: 0,
      invoicesFetched: 0,
      invoicesCreated: 0,
      invoicesSkippedDuplicate: 0,
      errors: [],
    });
  }

  // Regrouper strictement par client_uid résolu (aucun mélange entre comptes FactPulse)
  const groups = new Map<string, InboundCompanyRecord[]>();
  for (const c of eligibleCompanies) {
    const uid = resolveCompanyFactPulseClientUid(c, defaultClientUid, legacyCompanyIds);
    if (!uid) continue;
    const list = groups.get(uid) || [];
    list.push(c);
    groups.set(uid, list);
  }

  let invoicesFetched = 0;
  let invoicesCreated = 0;
  let invoicesSkippedDuplicate = 0;
  let companiesProcessed = 0;
  const errors: { scope: string; id?: string; message: string }[] = [];

  for (const [effectiveClientUid, groupCompanies] of groups.entries()) {

    // Curseur minimal du groupe (si une entreprise n'a jamais synchronisé, updatedAfter est null)
    let updatedAfter: string | null = null;
    if (groupCompanies.every((c) => Boolean(c.factpulse_last_inbound_sync_at))) {
      const sorted = groupCompanies
        .map((c) => c.factpulse_last_inbound_sync_at as string)
        .sort();
      updatedAfter = sorted[0] || null;
    }

    let token = "";
    const refreshGroupToken = async () => {
      token = await getToken(effectiveClientUid, true);
      return token;
    };

    try {
      token = await getToken(effectiveClientUid, false);
    } catch (tokErr: any) {
      errors.push({
        scope: "auth",
        id: effectiveClientUid || "default",
        message: redactFactPulseSecrets(tokErr?.message || "Erreur authentification FactPulse"),
      });
      continue;
    }

    let flows: AfnorFlowSearchItem[] = [];
    try {
      flows = await searchInboundFlows({
        fetchImpl,
        baseUrl,
        token,
        clientUid: effectiveClientUid,
        updatedAfter,
        refreshToken: refreshGroupToken,
      });
    } catch (searchErr: any) {
      errors.push({
        scope: "search",
        id: effectiveClientUid || "default",
        message: redactFactPulseSecrets(searchErr?.message || "Erreur lors du search flows FactPulse", [token]),
      });
      continue;
    }

    invoicesFetched += flows.length;
    let groupHadFatalFlowError = false;
    let maxUpdatedAt = updatedAfter;

    for (const flow of flows) {
      if (flow.updatedAt && (!maxUpdatedAt || flow.updatedAt > maxUpdatedAt)) {
        maxUpdatedAt = flow.updatedAt;
      }
      try {
        const res = await importSingleInboundFlow({
          flowId: flow.flowId,
          adminClient,
          fetchImpl,
          baseUrl,
          token,
          clientUid: effectiveClientUid,
          defaultClientUid,
          legacyCompanyIds,
          companies: groupCompanies,
          allowProduction,
          allowedCompanyIds,
          bypassAllowedCompanyIds: allowedList.length === 0,
          refreshToken: refreshGroupToken,
        });
        if (res.status === "created") invoicesCreated++;
        else if (res.status === "duplicate") invoicesSkippedDuplicate++;
        else if (res.status === "error") {
          groupHadFatalFlowError = true;
          errors.push({
            scope: "flow",
            id: flow.flowId,
            message: redactFactPulseSecrets(res.reason || "Erreur import flux", [token]),
          });
        }
      } catch (flowErr: any) {
        groupHadFatalFlowError = true;
        errors.push({
          scope: "flow",
          id: flow.flowId,
          message: redactFactPulseSecrets(flowErr?.message || "Exception import flux", [token]),
        });
      }
    }

    // Avancer le curseur par entreprise uniquement si aucun flux de ce lot n'a échoué (sinon on reprend au curseur précédent au prochain run)
    if (!groupHadFatalFlowError) {
      const nextCursor = maxUpdatedAt || new Date().toISOString();
      for (const comp of groupCompanies) {
        await adminClient
          .from("companies")
          .update({ factpulse_last_inbound_sync_at: nextCursor })
          .eq("id", comp.id);
      }
    }
    companiesProcessed += groupCompanies.length;
  }

  const finalStatus: InboundBatchSummary["status"] =
    errors.length === 0
      ? "success"
      : invoicesCreated > 0 || companiesProcessed > 0
      ? "partial_error"
      : "error";

  return await finishRun({
    runId,
    status: finalStatus,
    companiesProcessed,
    invoicesFetched,
    invoicesCreated,
    invoicesSkippedDuplicate,
    errors,
  });
}
