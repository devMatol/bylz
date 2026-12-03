import type { Company, CompanyStructure, UrssafFreq } from "../types/database";

export type UrssafFrequencyOption = UrssafFreq | "not_concerned";

const URSSAF_EXEMPT_STORAGE_PREFIX = "bylz_urssaf_exempt_";

/**
 * Retourne true pour toute structure de société (EURL, SARL, SAS, SASU...),
 * par opposition au statut micro-entreprise.
 */
export function isSocietyStructure(structure?: CompanyStructure | string | null): boolean {
  if (!structure) return false;
  return structure !== "micro";
}

/**
 * Pré-sélectionne l'option URSSAF par défaut selon la forme juridique.
 */
export function getDefaultUrssafOption(structure?: CompanyStructure | string | null): UrssafFrequencyOption {
  return isSocietyStructure(structure) ? "not_concerned" : "monthly";
}

/**
 * Convertit l'option UI vers une valeur acceptée par l'enum PostgreSQL `urssaf_freq`
 * ('monthly' | 'quarterly') afin d'éviter toute migration SQL bloquante.
 */
export function toDbUrssafFrequency(option: UrssafFrequencyOption): UrssafFreq {
  return option === "monthly" ? "monthly" : "quarterly";
}

/**
 * Persiste localement si une société souhaite explicitement suivre ou ignorer
 * l'affichage micro-entreprise / URSSAF sur cet appareil.
 */
export function setCompanyUrssafPreference(
  companyId: string | null | undefined,
  option: UrssafFrequencyOption
): void {
  if (!companyId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${URSSAF_EXEMPT_STORAGE_PREFIX}${companyId}`,
      option === "not_concerned" ? "true" : "false"
    );
  } catch {
    // Stockage local indisponible (navigation privée stricte)
  }
}

export function getStoredCompanyUrssafExempt(companyId?: string | null): boolean | null {
  if (!companyId || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${URSSAF_EXEMPT_STORAGE_PREFIX}${companyId}`);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {
    // Ignorer
  }
  return null;
}

/**
 * Retourne la valeur UI de fréquence URSSAF à afficher dans Paramètres.
 */
export function resolveCompanyUrssafOption(
  company?: Pick<Company, "id" | "structure" | "urssaf_frequency"> | null
): UrssafFrequencyOption {
  if (!company) return "monthly";
  const storedExempt = getStoredCompanyUrssafExempt(company.id);
  if (storedExempt === true) return "not_concerned";
  if (storedExempt === false) return company.urssaf_frequency || "monthly";
  if (isSocietyStructure(company.structure)) return "not_concerned";
  return company.urssaf_frequency || "monthly";
}

/**
 * Indique si les écrans/notifications URSSAF micro-entreprise doivent être masqués.
 * Toute société est exemptée par défaut, sauf choix manuel contraire ("monthly"/"quarterly").
 */
export function isCompanyUrssafExempt(
  company?: Pick<Company, "id" | "structure" | "urssaf_frequency"> | null
): boolean {
  if (!company) return false;
  return resolveCompanyUrssafOption(company) === "not_concerned";
}

/**
 * Empêche l'envoi de rappels URSSAF micro-entreprise aux sociétés ou entreprises exemptées.
 */
export function shouldSendUrssafReminder(params: {
  structure?: string | null;
  isUrssafExempt?: boolean;
}): boolean {
  if (params.isUrssafExempt) return false;
  if (params.structure && params.structure !== "micro") return false;
  return true;
}
