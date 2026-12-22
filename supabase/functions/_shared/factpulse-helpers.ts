/**
 * Fonctions pures et partagées pour l'intégration FactPulse
 * - Validation d'adresses
 * - Concordance arithmétique de TVA et totaux
 * - Mapping des codes statut du cycle de vie (AFNOR XP Z12-012 / DGFIP / Invopop)
 * - Vérification cryptographique des signatures de webhook et limitation anti-rejeu
 * - Filtrage strict des données à caractère personnel (RGPD)
 */

/**
 * Contrôle strict fail-closed d'autorisation d'émission FactPulse.
 * L'URL étant unique (https://factpulse.fr/api/v1), aucun envoi réseau
 * n'est autorisé sans accord explicite FACTPULSE_ALLOW_PRODUCTION="true".
 */
export function isFactPulseTransmissionAllowed(
  envAllowProduction?: string | null,
  companyId?: string | null,
  envAllowedCompanyIds?: string | null
): {
  allowed: boolean;
  status?: number;
  errorCode?: string;
  error?: string;
} {
  if (envAllowProduction !== "true") {
    return {
      allowed: false,
      status: 403,
      errorCode: "production_disabled",
      error: "Transmission à la facturation électronique désactivée pour le moment.",
    };
  }

  // Liste blanche optionnelle d'entreprises autorisées (séparées par des virgules)
  if (envAllowedCompanyIds && envAllowedCompanyIds.trim() !== "") {
    const allowedList = envAllowedCompanyIds
      .split(",")
      .map((id) => id.trim())
      .filter((id) => id.length > 0);

    if (allowedList.length > 0) {
      if (!companyId || !allowedList.includes(companyId)) {
        return {
          allowed: false,
          status: 403,
          errorCode: "company_not_allowed",
          error: "Transmission à la facturation électronique non autorisée pour cette entreprise.",
        };
      }
    }
  }

  return { allowed: true };
}

export interface FactPulseAddressInput {
  address?: string | null;
  postal_code?: string | null;
  city?: string | null;
}

/**
 * Valide qu'une adresse comporte rue, code postal et ville non vides.
 * Bloque avec un message explicite adapté au rôle.
 */
export function validateFactPulseAddress(
  input: FactPulseAddressInput | null | undefined,
  role: "émetteur" | "client"
): { valid: boolean; street: string; postalCode: string; city: string; error?: string } {
  const street = (input?.address || "").trim();
  const postalCode = (input?.postal_code || "").trim();
  const city = (input?.city || "").trim();

  if (!street || !postalCode || !city) {
    const error =
      role === "émetteur"
        ? "Adresse de l'émetteur incomplète. L'adresse (rue), le code postal et la ville sont obligatoires pour la facturation électronique."
        : "Adresse du client B2B incomplète. L'adresse (rue), le code postal et la ville sont obligatoires pour la facturation électronique.";
    return { valid: false, street, postalCode, city, error };
  }

  return { valid: true, street, postalCode, city };
}

export interface FactPulseLineAllowance {
  chargeIndicator: false;
  actualAmount: number;
  calculationPercent?: number;
  reason: string;
  reasonCode: string;
}

export interface FactPulseDocumentAllowance {
  chargeIndicator: false;
  actualAmount: number;
  calculationPercent?: number;
  vatRate: number;
  vatCategory: string;
  reason: string;
  reasonCode: string;
}

export interface FactPulseGlobalDiscount {
  discountType?: "percent" | "amount" | null;
  discountValue?: number | null;
}

export interface FactPulseLineInput {
  line_type?: "item" | "section" | "comment" | string | null;
  quantity: number;
  unitPrice: number;
  vatRate?: number;
  discountType?: "percent" | "amount" | null;
  discountValue?: number | null;
  allowances?: FactPulseLineAllowance[];
}

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const rounded = Math.round((n + Math.sign(n || 1) * Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Calcule les remises EN 16931 (BG-27 niveau ligne et BG-20 niveau document)
 * ainsi que les totaux HT / TVA / TTC concordants au centime.
 */
export function computeFactPulseDiscountsAndTotals(
  lines: FactPulseLineInput[],
  vatRegime: "franchise" | "vat" = "franchise",
  globalDiscount?: FactPulseGlobalDiscount | null
): {
  lineNetAmounts: number[];
  lineAllowances: FactPulseLineAllowance[][];
  documentAllowances: FactPulseDocumentAllowance[];
  grossHt: number;
  lineDiscountsHt: number;
  globalDiscountHt: number;
  computedHt: number;
  computedVat: number;
  computedTtc: number;
} {
  const isFranchise = vatRegime === "franchise";
  const lineNetAmounts: number[] = [];
  const lineAllowances: FactPulseLineAllowance[][] = [];

  let grossHt = 0;
  let lineDiscountsHt = 0;
  let subtotalBeforeGlobal = 0;
  const bucketMap = new Map<number, number>();

  for (const l of lines) {
    if (l.line_type === "section" || l.line_type === "comment") {
      continue;
    }
    const qty = Number(l.quantity) || 0;
    const pu = Number(l.unitPrice) || 0;
    const gHt = round2(qty * pu);
    const sgn = gHt < 0 ? -1 : 1;
    const absG = Math.abs(gHt);

    const dType = l.discountType === "percent" || l.discountType === "amount" ? l.discountType : null;
    const rawVal = Number(l.discountValue) || 0;
    let discAbs = 0;
    let effVal = 0;
    if (dType === "percent" && rawVal > 0) {
      effVal = Math.min(100, rawVal);
      discAbs = round2((absG * effVal) / 100);
    } else if (dType === "amount" && rawVal > 0) {
      effVal = round2(rawVal);
      discAbs = Math.min(absG, effVal);
    }

    const discHt = round2(sgn * discAbs);
    const netHt = round2(gHt - discHt);
    const rate = isFranchise ? 0 : (l.vatRate !== undefined ? Number(l.vatRate) : 20);

    grossHt = round2(grossHt + gHt);
    lineDiscountsHt = round2(lineDiscountsHt + discHt);
    subtotalBeforeGlobal = round2(subtotalBeforeGlobal + netHt);
    lineNetAmounts.push(netHt);

    if (discAbs > 0) {
      lineAllowances.push([
        {
          chargeIndicator: false,
          actualAmount: discAbs,
          ...(dType === "percent" ? { calculationPercent: effVal } : {}),
          reason: "Remise commerciale",
          reasonCode: "95",
        },
      ]);
    } else {
      lineAllowances.push([]);
    }

    bucketMap.set(rate, round2((bucketMap.get(rate) || 0) + netHt));
  }

  const docSign = subtotalBeforeGlobal < 0 ? -1 : 1;
  const absSub = Math.abs(subtotalBeforeGlobal);
  const gType =
    globalDiscount?.discountType === "percent" || globalDiscount?.discountType === "amount"
      ? globalDiscount.discountType
      : null;
  const rawGVal = Number(globalDiscount?.discountValue) || 0;
  let gDiscAbs = 0;
  let effGVal = 0;
  if (gType === "percent" && rawGVal > 0) {
    effGVal = Math.min(100, rawGVal);
    gDiscAbs = round2((absSub * effGVal) / 100);
  } else if (gType === "amount" && rawGVal > 0) {
    effGVal = round2(rawGVal);
    gDiscAbs = Math.min(absSub, effGVal);
  }

  const globalDiscountHt = round2(docSign * gDiscAbs);
  const computedHt = round2(subtotalBeforeGlobal - globalDiscountHt);

  const entries = Array.from(bucketMap.entries()).sort((a, b) => b[0] - a[0]);
  const documentAllowances: FactPulseDocumentAllowance[] = [];
  let computedVat = 0;

  if (entries.length > 0) {
    let allocatedSum = 0;
    let largestIdx = 0;
    let largestAbs = -1;

    const rawBuckets = entries.map(([rate, base], idx) => {
      if (Math.abs(base) > largestAbs) {
        largestAbs = Math.abs(base);
        largestIdx = idx;
      }
      const alloc =
        absSub > 0 && globalDiscountHt !== 0
          ? round2((globalDiscountHt * Math.abs(base)) / absSub)
          : 0;
      allocatedSum = round2(allocatedSum + alloc);
      return { rate, base, alloc };
    });

    if (globalDiscountHt !== 0 && rawBuckets.length > 0) {
      const residual = round2(globalDiscountHt - allocatedSum);
      if (residual !== 0) {
        rawBuckets[largestIdx].alloc = round2(rawBuckets[largestIdx].alloc + residual);
      }
    }

    for (const b of rawBuckets) {
      if (Math.abs(b.alloc) > 0) {
        documentAllowances.push({
          chargeIndicator: false,
          actualAmount: Math.abs(b.alloc),
          ...(gType === "percent" ? { calculationPercent: effGVal } : {}),
          vatRate: isFranchise ? 0 : b.rate,
          vatCategory: isFranchise ? "E" : b.rate === 0 ? "Z" : "S",
          reason: "Remise globale",
          reasonCode: "95",
        });
      }
      const taxableBase = round2(b.base - b.alloc);
      if (!isFranchise) {
        computedVat = round2(computedVat + round2((taxableBase * b.rate) / 100));
      }
    }
  }

  const computedTtc = round2(computedHt + computedVat);

  return {
    lineNetAmounts,
    lineAllowances,
    documentAllowances,
    grossHt,
    lineDiscountsHt,
    globalDiscountHt,
    computedHt,
    computedVat,
    computedTtc,
  };
}

/**
 * Contrôle l'arithmétique exacte entre les lignes (avec remises ligne et globale)
 * et les totaux enregistrés sur la facture.
 * Évite tout rejet Schematron (BR-CO-10, BR-CO-13, BR-CO-15, etc.).
 */
export function verifyInvoiceTotalsConcordance(
  lines: FactPulseLineInput[],
  invoiceTotalHt: number,
  invoiceTotalVat: number,
  invoiceTotalTtc: number,
  vatRegime: "franchise" | "vat" = "franchise",
  globalDiscount?: FactPulseGlobalDiscount | null
): {
  valid: boolean;
  computedHt: number;
  computedVat: number;
  computedTtc: number;
  error?: string;
} {
  const { computedHt, computedVat, computedTtc } = computeFactPulseDiscountsAndTotals(
    lines,
    vatRegime,
    globalDiscount
  );

  const diffHt = Math.abs(computedHt - Number(invoiceTotalHt || 0));
  const diffVat = Math.abs(computedVat - Number(invoiceTotalVat || 0));
  const diffTtc = Math.abs(computedTtc - Number(invoiceTotalTtc || 0));

  if (diffHt > 0.05) {
    return {
      valid: false,
      computedHt,
      computedVat,
      computedTtc,
      error: `Écart arithmétique sur le total HT : lignes (${computedHt.toFixed(2)} €) vs facture (${Number(invoiceTotalHt).toFixed(2)} €).`,
    };
  }

  if (diffVat > 0.05) {
    return {
      valid: false,
      computedHt,
      computedVat,
      computedTtc,
      error: `Écart arithmétique sur le total TVA : lignes (${computedVat.toFixed(2)} €) vs facture (${Number(invoiceTotalVat).toFixed(2)} €).`,
    };
  }

  if (diffTtc > 0.05) {
    return {
      valid: false,
      computedHt,
      computedVat,
      computedTtc,
      error: `Écart arithmétique sur le total TTC : calculé (${computedTtc.toFixed(2)} €) vs facture (${Number(invoiceTotalTtc).toFixed(2)} €).`,
    };
  }

  return { valid: true, computedHt, computedVat, computedTtc };
}

export interface PaStatusMapping {
  pa_status: "submitted" | "delivered" | "accepted" | "rejected" | "litigation" | "suspended" | null;
  rank: number;
  code: number;
  label: string;
  isKnown: boolean;
  isTerminal: boolean;
}

/**
 * Rang de priorité des statuts pour empêcher toute régression dans le cycle de vie
 */
export function getPaStatusRank(status: string | null | undefined): number {
  switch (status) {
    case "none":
      return 0;
    case "submitting":
      return 5;
    case "submitted":
      return 10;
    case "delivered":
      return 20;
    case "litigation":
      return 25;
    case "suspended":
      return 26;
    case "accepted":
      return 30;
    case "rejected":
      return 40;
    default:
      return 0;
  }
}

/**
 * Mapping des codes du cycle de vie du statut de facture.
 * Source normative :
 * - Norme AFNOR XP Z12-012 (Tableau BR-FR-CDV-CL-06)
 * - Spécifications DGFIP Facturation Électronique Annexe 6 (Cycle de vie des flux)
 * - Invopop French Public Administration status guide (https://docs.invopop.com/guides/fr-pa-status)
 * - FactPulse API Documentation (https://factpulse.fr/api/facturation/documentation)
 *
 * Définition exhaustive des codes 200 à 213 :
 * 200 : Déposée (par le fournisseur) -> submitted (rank 10)
 * 201 : Émise (par la plateforme) -> submitted (rank 11)
 * 202 : Reçue (par la plateforme destinataire) -> submitted (rank 12)
 * 203 : Mise à disposition (de l'acheteur) -> delivered (rank 20)
 * 204 : Prise en charge (par l'acheteur) -> delivered (rank 21)
 * 205 : Approuvée (par l'acheteur) -> accepted (rank 30)
 * 206 : Approuvée partiellement -> accepted (rank 31)
 * 207 : En litige -> litigation (rank 25) (distinct de submitted)
 * 208 : Suspendue -> suspended (rank 26) (distinct de submitted)
 * 209 : Complétée -> null (rank 22) (statut informatif d'enrichissement de données, n'est PAS un rejet)
 * 210 : Refusée (par l'acheteur) -> rejected (rank 40, terminal)
 * 211 : Paiement transmis -> accepted (rank 32)
 * 212 : Encaissée -> accepted (rank 33, terminal)
 * 213 : Rejetée par la plateforme -> rejected (rank 40, terminal)
 */
export function mapCdarStatusCodeToPaStatus(
  statusCode: number | string | null | undefined,
  eventType?: string
): PaStatusMapping {
  const code = Number(statusCode);

  switch (code) {
    case 200:
      return { pa_status: "submitted", rank: 10, code: 200, label: "Déposée", isKnown: true, isTerminal: false };
    case 201:
      return { pa_status: "submitted", rank: 11, code: 201, label: "Émise", isKnown: true, isTerminal: false };
    case 202:
      return { pa_status: "submitted", rank: 12, code: 202, label: "Reçue", isKnown: true, isTerminal: false };
    case 203:
      return { pa_status: "delivered", rank: 20, code: 203, label: "Mise à disposition", isKnown: true, isTerminal: false };
    case 204:
      return { pa_status: "delivered", rank: 21, code: 204, label: "Prise en charge", isKnown: true, isTerminal: false };
    case 205:
      return { pa_status: "accepted", rank: 30, code: 205, label: "Approuvée", isKnown: true, isTerminal: false };
    case 206:
      return { pa_status: "accepted", rank: 31, code: 206, label: "Approuvée partiellement", isKnown: true, isTerminal: false };
    case 207:
      return { pa_status: "litigation", rank: 25, code: 207, label: "En litige", isKnown: true, isTerminal: false };
    case 208:
      return { pa_status: "suspended", rank: 26, code: 208, label: "Suspendue", isKnown: true, isTerminal: false };
    case 209:
      // 209 n'est PAS un rejet, mais une notification de complétion de métadonnées
      return { pa_status: null, rank: 22, code: 209, label: "Complétée", isKnown: true, isTerminal: false };
    case 210:
      return { pa_status: "rejected", rank: 40, code: 210, label: "Refusée", isKnown: true, isTerminal: true };
    case 211:
      return { pa_status: "accepted", rank: 32, code: 211, label: "Paiement transmis", isKnown: true, isTerminal: false };
    case 212:
      return { pa_status: "accepted", rank: 33, code: 212, label: "Encaissée", isKnown: true, isTerminal: true };
    case 213:
      return { pa_status: "rejected", rank: 40, code: 213, label: "Rejetée par la plateforme", isKnown: true, isTerminal: true };
    default:
      if (eventType === "submission.completed") {
        return { pa_status: "submitted", rank: 10, code: 200, label: "Soumission confirmée par l'API", isKnown: true, isTerminal: false };
      }
      if (eventType === "submission.partial") {
        return { pa_status: "submitted", rank: 10, code: 206, label: "Soumission partielle", isKnown: true, isTerminal: false };
      }
      if (eventType === "submission.failed") {
        return { pa_status: "rejected", rank: 40, code: 213, label: "Échec de soumission", isKnown: true, isTerminal: true };
      }
      if (eventType === "generation.completed") {
        return { pa_status: "submitted", rank: 10, code: 200, label: "Génération Factur-X terminée", isKnown: true, isTerminal: false };
      }
      if (eventType === "generation.failed") {
        return { pa_status: "rejected", rank: 40, code: 213, label: "Échec de génération Factur-X", isKnown: true, isTerminal: true };
      }
      return { pa_status: null, rank: 0, code: code || 0, label: `Statut non répertorié (${statusCode})`, isKnown: false, isTerminal: false };
  }
}

/**
 * Vérification HMAC-SHA256 à temps constant et contrôle d'horodatage anti-rejeu.
 * Référence documentation FactPulse SDK & Webhooks : https://factpulse.fr/api/facturation/documentation
 *
 * Header 'X-Webhook-Signature' : sha256=<hex> ou hex direct.
 * Si X-Webhook-Timestamp est présent, l'absence ou expiration (>300s) rejette la requête.
 */
export async function verifyWebhookSignatureAndTime(
  rawBody: string,
  signatureHeader: string | null | undefined,
  timestampHeader: string | null | undefined,
  secret: string | null | undefined,
  maxDriftSeconds = 300,
  nowTimestampSec = Math.floor(Date.now() / 1000)
): Promise<{ valid: boolean; reason?: string }> {
  // Échec fermé : si le secret est absent ou vide, refus systématique
  if (!secret || secret.trim() === "") {
    return { valid: false, reason: "Secret webhook non configuré (échec fermé)." };
  }

  if (!signatureHeader || signatureHeader.trim() === "") {
    return { valid: false, reason: "En-tête X-Webhook-Signature manquant." };
  }

  // Contrôle de l'horodatage anti-rejeu
  if (timestampHeader) {
    const eventTime = parseInt(timestampHeader, 10);
    if (Number.isNaN(eventTime)) {
      return { valid: false, reason: "En-tête X-Webhook-Timestamp invalide." };
    }
    const drift = Math.abs(nowTimestampSec - eventTime);
    if (drift > maxDriftSeconds) {
      return { valid: false, reason: `Horodatage expiré ou hors tolérance (écart: ${drift}s > ${maxDriftSeconds}s).` };
    }
  }

  try {
    const encoder = new TextEncoder();
    const keyData = encoder.encode(secret.trim());
    const key = await crypto.subtle.importKey(
      "raw",
      keyData,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const cleanHex = signatureHeader.trim().replace(/^sha256=/i, "");
    if (cleanHex.length % 2 !== 0) {
      return { valid: false, reason: "Format de signature hexadécimal invalide." };
    }

    const sigBytes = new Uint8Array(cleanHex.length / 2);
    for (let i = 0; i < cleanHex.length; i += 2) {
      sigBytes[i / 2] = parseInt(cleanHex.substring(i, i + 2), 16);
    }

    // FactPulse signe soit le corps brut, soit timestamp + "." + corps si timestamp fourni
    const bodyBytes = encoder.encode(rawBody);
    let isValid = await crypto.subtle.verify("HMAC", key, sigBytes, bodyBytes);

    if (!isValid && timestampHeader) {
      const combined = encoder.encode(`${timestampHeader}.${rawBody}`);
      isValid = await crypto.subtle.verify("HMAC", key, sigBytes, combined);
    }

    if (!isValid) {
      return { valid: false, reason: "Signature HMAC invalide." };
    }

    return { valid: true };
  } catch (err: any) {
    return { valid: false, reason: `Erreur cryptographique : ${err.message}` };
  }
}

/**
 * Nettoyage récursif de toutes les données personnelles (RGPD) avant enregistrement dans les logs ou tables.
 */
export function sanitizeWebhookPayload(payload: any): any {
  if (!payload || typeof payload !== "object") return {};
  if (Array.isArray(payload)) {
    return payload.map(sanitizeWebhookPayload);
  }

  const clean: Record<string, any> = {};
  const piiKeys = new Set([
    "email",
    "phone",
    "telephone",
    "customer_name",
    "client_name",
    "buyer_name",
    "seller_name",
    "first_name",
    "last_name",
    "nom",
    "prenom",
    "iban",
    "bic",
    "address",
    "street",
    "pdp_credentials",
    "password",
    "token",
    "secret",
  ]);

  for (const [k, v] of Object.entries(payload)) {
    const lowerKey = k.toLowerCase();
    if (piiKeys.has(lowerKey)) {
      clean[k] = "[MASQUÉ]";
    } else if (typeof v === "string") {
      if (v.length > 100 && /^[A-Za-z0-9+/=]+$/.test(v.slice(0, 80))) {
        clean[k] = `${v.slice(0, 30)}... [TRONQUÉ ${v.length} octets]`;
      } else {
        clean[k] = v;
      }
    } else if (typeof v === "object" && v !== null) {
      clean[k] = sanitizeWebhookPayload(v);
    } else {
      clean[k] = v;
    }
  }

  return clean;
}

/**
 * Récupération des transmissions orphelines bloquées au statut 'submitting' :
 * Si une facture est 'submitting' depuis plus de thresholdMinutes (défaut: 10 min),
 * son statut est réinitialisé à 'none' afin de débloquer de nouveaux essais.
 */
export async function recoverStaleSubmittingStatus(
  client: any,
  invoiceId: string,
  thresholdMinutes = 10,
  nowMs = Date.now()
): Promise<{ recovered: boolean }> {
  const thresholdDate = new Date(nowMs - thresholdMinutes * 60 * 1000).toISOString();

  if (typeof client.query === "function") {
    const res = await client.query(
      "UPDATE public.invoices SET pa_status = 'none' WHERE id = $1 AND pa_status = 'submitting' AND pa_status_updated_at < $2 RETURNING id;",
      [invoiceId, thresholdDate]
    );
    return { recovered: res.rows.length > 0 };
  }

  const { data, error } = await client
    .from("invoices")
    .update({ pa_status: "none" })
    .eq("id", invoiceId)
    .eq("pa_status", "submitting")
    .lt("pa_status_updated_at", thresholdDate)
    .select("id");

  if (error) {
    console.warn("Avertissement lors de la récupération du statut bloqué :", error.message);
    return { recovered: false };
  }

  return { recovered: Array.isArray(data) && data.length > 0 };
}

/**
 * Réservation atomique avant tout appel externe payant.
 * Seules les factures avec pa_status IN ('none', 'rejected') peuvent être réservées.
 */
export async function attemptAtomicReservation(
  client: any,
  invoiceId: string
): Promise<{ reserved: boolean; error?: string }> {
  if (typeof client.query === "function") {
    const res = await client.query(
      "UPDATE public.invoices SET pa_status = 'submitting' WHERE id = $1 AND pa_status IN ('none', 'rejected') RETURNING id, pa_status;",
      [invoiceId]
    );
    if (res.rows.length === 0) {
      return {
        reserved: false,
        error: "Une transmission pour cette facture est déjà en cours ou a été validée simultanément.",
      };
    }
    return { reserved: true };
  }

  const { data, error } = await client
    .from("invoices")
    .update({ pa_status: "submitting" })
    .eq("id", invoiceId)
    .in("pa_status", ["none", "rejected"])
    .select("id, pa_status")
    .maybeSingle();

  if (error) {
    return { reserved: false, error: error.message };
  }

  if (!data) {
    return {
      reserved: false,
      error: "Une transmission pour cette facture est déjà en cours ou a été validée simultanément.",
    };
  }

  return { reserved: true };
}

/**
 * Décision de succès d'une soumission FactPulse :
 * Succès UNIQUEMENT si afnorResult.flowId est présent et non vide.
 * Plus aucun repli sur destinationType.
 */
export function decideSubmissionSuccess(resData: any): {
  success: boolean;
  flowId?: string;
  rejectionReason?: string;
} {
  const flowId = resData?.afnorResult?.flowId;
  if (flowId && typeof flowId === "string" && flowId.trim() !== "") {
    return { success: true, flowId: flowId.trim() };
  }

  const rejectionReason =
    resData?.afnorResult?.rejectionReason ||
    resData?.afnorResult?.error ||
    resData?.message ||
    resData?.detail ||
    "Rejet FactPulse : aucun identifiant de flux AFNOR (flowId) attribué.";

  return { success: false, rejectionReason };
}

/**
 * Restauration de l'état précédent en cas d'échec ou d'exception.
 */
export async function restorePreviousStatus(
  client: any,
  invoiceId: string,
  previousStatus: string,
  rejectionReason?: string | null
): Promise<void> {
  const updateData: Record<string, any> = {
    pa_status: previousStatus,
  };
  if (rejectionReason !== undefined) {
    updateData.pa_rejection_reason = rejectionReason;
  }

  if (typeof client.query === "function") {
    await client.query(
      "UPDATE public.invoices SET pa_status = $1, pa_rejection_reason = $2 WHERE id = $3;",
      [previousStatus, rejectionReason || null, invoiceId]
    );
    return;
  }

  await client
    .from("invoices")
    .update(updateData)
    .eq("id", invoiceId);
}


/**
 * Extraction et validation stricte de l'IBAN fournisseur (émetteur de la facture).
 * Norme Factur-X / FactPulse P0.1 : l'IBAN du fournisseur est obligatoire pour la génération et soumission.
 * Vérifie d'abord company.iban ou sellerSnap.iban, ou extrait un IBAN depuis invoice_footer.
 * Si absent ou invalide, refuse avant tout appel API tiers.
 */
export function extractAndValidateCompanyIban(
  company: { iban?: string | null; invoice_footer?: string | null } | null | undefined,
  sellerSnap?: { iban?: string | null; invoice_footer?: string | null } | null | undefined
): { valid: boolean; iban?: string; error?: string } {
  const direct = (company?.iban || sellerSnap?.iban || "").trim().replace(/\s+/g, "").toUpperCase();
  if (direct) {
    if (/^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$/.test(direct)) {
      return { valid: true, iban: direct };
    }
    return {
      valid: false,
      error: "Format d'IBAN invalide. Veuillez corriger votre IBAN dans Paramètres.",
    };
  }

  // Repli : extraction depuis invoice_footer (ex: 'IBAN : FR76 ...')
  const footer = String(sellerSnap?.invoice_footer || company?.invoice_footer || "");
  
  // 1. Recherche par mot-clé explicite 'IBAN :'
  const keywordMatch = footer.match(/IBAN\s*[:=]?\s*([A-Z0-9\s]{14,35})/i);
  if (keywordMatch) {
    const candidate = keywordMatch[1].replace(/\s+/g, "").toUpperCase();
    const frPrefix = candidate.match(/^(FR\d{2}[A-Z0-9]{23})/);
    if (frPrefix) {
      return { valid: true, iban: frPrefix[1] };
    }
    if (/^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$/.test(candidate)) {
      return { valid: true, iban: candidate };
    }
  }

  // 2. Recherche générale d'un IBAN français (FR + 2 chiffres + 23 caractères alphanumériques)
  const cleanedFooter = footer.replace(/\s+/g, "");
  const generalFrMatch = cleanedFooter.match(/(FR\d{2}[A-Z0-9]{23})/i);
  if (generalFrMatch) {
    return { valid: true, iban: generalFrMatch[1].toUpperCase() };
  }

  return {
    valid: false,
    error: "Renseignez votre IBAN dans Paramètres avant la transmission à la facturation électronique.",
  };
}

/**
 * Contrôle de présence et validité du SIREN client (acheteur B2B).
 * En facturation électronique B2B (normes AFNOR XP Z12-012, BR-FR-21 / BT-47 / BT-49),
 * le client doit obligatoirement avoir un numéro SIREN valide de 9 chiffres.
 */
export function validateClientSirenForPa(
  buyer: { siren?: string | null; siret?: string | null } | null | undefined
): { valid: boolean; siren?: string; error?: string } {
  const siret = (buyer?.siret || "").replace(/\s+/g, "");
  const siren = (buyer?.siren || (siret.length >= 9 ? siret.slice(0, 9) : "")).replace(/\s+/g, "");

  if (!siren || siren.length !== 9 || !/^\d{9}$/.test(siren) || siren === "000000000") {
    return {
      valid: false,
      error: "Le client doit avoir un SIREN pour la facturation électronique B2B.",
    };
  }

  return { valid: true, siren };
}
