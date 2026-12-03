export interface SiretSiegeSummary {
  siret: string;
  address: string;
  postal_code: string;
  city: string;
  naf_code: string;
}

export interface SiretLookupResult {
  siret: string;
  siren: string;
  legal_name: string;
  address: string;
  postal_code: string;
  city: string;
  naf_code: string;
  naf_label: string;
  active: boolean;
  legal_unit_active: boolean;
  categorie_juridique: string;
  active_siege: SiretSiegeSummary | null;
}

interface RawGovEtablissement {
  siret?: string;
  adresse?: string;
  adresse_complete?: string;
  code_postal?: string;
  libelle_commune?: string;
  activite_principale?: string;
  etat_administratif?: string;
  est_siege?: boolean;
}

interface RawGovCompanyResult {
  siren?: string;
  nom_complet?: string;
  nom_raison_sociale?: string;
  activite_principale?: string;
  etat_administratif?: string;
  nature_juridique?: string;
  siege?: RawGovEtablissement;
  matching_etablissements?: RawGovEtablissement[];
}

interface RawGovResponse {
  results?: RawGovCompanyResult[];
}

function buildEtabAddress(etab: RawGovEtablissement | undefined): string {
  if (!etab) return "";
  return (
    etab.adresse ||
    etab.adresse_complete ||
    `${etab.code_postal || ""} ${etab.libelle_commune || ""}`.trim()
  ).trim();
}

function toSiegeSummary(
  etab: RawGovEtablissement | undefined,
  fallbackNaf: string
): SiretSiegeSummary | null {
  if (!etab || !etab.siret) return null;
  return {
    siret: etab.siret,
    address: buildEtabAddress(etab),
    postal_code: etab.code_postal || "",
    city: etab.libelle_commune || "",
    naf_code: etab.activite_principale || fallbackNaf || "",
  };
}

/**
 * Parse une réponse de recherche-entreprises.api.gouv.fr en veillant à :
 * - sélectionner l'établissement exact quand un SIRET (14 chiffres) est saisi ;
 * - sélectionner le siège actif (ou un établissement actif) quand un SIREN (9 chiffres) est saisi,
 *   même si d'anciens établissements de l'entreprise sont fermés ;
 * - exposer `active_siege` si l'utilisateur a saisi un ancien établissement fermé d'une société active.
 */
export function parseRechercheEntreprisesResult(
  govData: RawGovResponse | null | undefined,
  queryDigits: string
): SiretLookupResult | null {
  const results = govData?.results;
  if (!Array.isArray(results) || results.length === 0) return null;

  const cleanDigits = queryDigits.replace(/\D/g, "");
  const sirenPrefix = cleanDigits.slice(0, 9);

  // Privilégier le résultat dont le SIREN ou l'un des établissements correspond exactement
  const firstResult =
    results.find(
      (r) =>
        r.siren === sirenPrefix ||
        r.siege?.siret === cleanDigits ||
        r.matching_etablissements?.some((e) => e.siret === cleanDigits)
    ) || results[0];

  if (!firstResult) return null;

  const matchingList = Array.isArray(firstResult.matching_etablissements)
    ? firstResult.matching_etablissements
    : [];
  const siege = firstResult.siege;

  let selectedEtab: RawGovEtablissement | undefined;

  if (cleanDigits.length === 14) {
    selectedEtab =
      matchingList.find((e) => e.siret === cleanDigits) ||
      (siege?.siret === cleanDigits ? siege : undefined);
  }

  if (!selectedEtab) {
    // Recherche par SIREN (9 chiffres) ou SIRET non trouvé dans matching_etablissements :
    // privilégier le siège s'il est actif, sinon un établissement actif, sinon le siège par défaut.
    const activeMatching = matchingList.find((e) => e.etat_administratif === "A");
    if (siege && (!siege.etat_administratif || siege.etat_administratif === "A")) {
      selectedEtab = siege;
    } else if (activeMatching) {
      selectedEtab = activeMatching;
    } else {
      selectedEtab = siege || matchingList[0] || {};
    }
  }

  const legalUnitActive = firstResult.etat_administratif === "A";
  // L'état de l'établissement sélectionné prime uniquement pour ce SIRET précis ;
  // si l'API n'indique pas d'état d'établissement, on reprend l'état de l'unité légale.
  const etabActive = selectedEtab?.etat_administratif
    ? selectedEtab.etat_administratif === "A"
    : legalUnitActive;

  const fallbackNaf = firstResult.activite_principale || "";
  const resolvedSiret =
    selectedEtab?.siret ||
    siege?.siret ||
    (cleanDigits.length === 14 ? cleanDigits : "");
  const resolvedSiren = firstResult.siren || resolvedSiret.slice(0, 9) || sirenPrefix;

  const activeSiegeCandidate =
    siege &&
    siege.etat_administratif === "A" &&
    siege.siret &&
    siege.siret !== resolvedSiret
      ? toSiegeSummary(siege, fallbackNaf)
      : !etabActive
        ? toSiegeSummary(
            matchingList.find((e) => e.etat_administratif === "A" && e.siret !== resolvedSiret),
            fallbackNaf
          )
        : null;

  return {
    siret: resolvedSiret,
    siren: resolvedSiren,
    legal_name:
      firstResult.nom_complet || firstResult.nom_raison_sociale || "Entreprise",
    address: buildEtabAddress(selectedEtab),
    postal_code: selectedEtab?.code_postal || "",
    city: selectedEtab?.libelle_commune || "",
    naf_code: selectedEtab?.activite_principale || fallbackNaf,
    naf_label: "",
    active: etabActive,
    legal_unit_active: legalUnitActive,
    categorie_juridique: String(firstResult.nature_juridique || ""),
    active_siege: activeSiegeCandidate,
  };
}

/**
 * Interroge directement l'API officielle Annuaire des Entreprises (SIREN 9 chiffres ou SIRET 14 chiffres),
 * avec fallback optionnel sur l'Edge Function `siret-lookup` si l'API publique est indisponible.
 */
export async function lookupCompanyBySiretOrSiren(
  rawInput: string,
  invokeEdgeFallback?: (siret: string) => Promise<Partial<SiretLookupResult> | null>
): Promise<SiretLookupResult | null> {
  const digits = rawInput.replace(/\D/g, "");
  if (digits.length !== 9 && digits.length !== 14) {
    throw new Error("Saisissez un SIREN (9 chiffres) ou un SIRET (14 chiffres).");
  }

  try {
    const res = await fetch(
      `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(digits)}`
    );
    if (res.ok) {
      const govJson = (await res.json()) as RawGovResponse;
      const parsed = parseRechercheEntreprisesResult(govJson, digits);
      if (parsed && parsed.siret.length === 14) {
        return parsed;
      }
      if (res.status === 200 && digits.length === 9 && (!govJson?.results || govJson.results.length === 0)) {
        return null;
      }
    }
  } catch {
    // Fallback vers Edge Function ci-dessous si SIRET 14 chiffres
  }

  if (digits.length === 14 && invokeEdgeFallback) {
    const edge = await invokeEdgeFallback(digits);
    if (edge && edge.legal_name) {
      return {
        siret: edge.siret || digits,
        siren: edge.siren || digits.slice(0, 9),
        legal_name: edge.legal_name,
        address: edge.address || "",
        postal_code: edge.postal_code || "",
        city: edge.city || "",
        naf_code: edge.naf_code || "",
        naf_label: edge.naf_label || "",
        active: edge.active ?? true,
        legal_unit_active: edge.legal_unit_active ?? (edge.active ?? true),
        categorie_juridique: edge.categorie_juridique || "",
        active_siege: edge.active_siege || null,
      };
    }
  }

  return null;
}
