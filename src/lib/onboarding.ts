import type { ActivityType, CompanyStructure } from "../types/database";
import type { UrssafFrequencyOption } from "./urssafChoice";

export interface OnboardingData {
  siret: string;
  legalName: string;
  address: string;
  nafCode: string;
  nafLabel: string;
  active: boolean;
  activityType: ActivityType | null;
  urssafFrequency: UrssafFrequencyOption;
  vatRegime: "franchise" | "vat";
  structure: CompanyStructure;
  logoUrl: string | null;
  commercialName: string;
  accentColor: string;
  iban: string;
  paymentConditions: string[];
  customMention: string;
}

export const PAYMENT_CONDITIONS = [
  "Paiement à réception de facture",
  "Pénalités de retard : 3 fois le taux d'intérêt légal",
  "Indemnité forfaitaire de recouvrement : 40 €",
  "Escompte pour paiement anticipé : néant",
] as const;

export const DEFAULT_PAYMENT_CONDITIONS = [
  "Pénalités de retard : 3 fois le taux d'intérêt légal",
  "Indemnité forfaitaire de recouvrement : 40 €",
];

export function formatIban(raw: string): string {
  const cleaned = String(raw || "").replace(/\s/g, "").toUpperCase();
  return cleaned.replace(/(.{4})/g, "$1 ").trim();
}

export function normalizeIban(raw: string | null | undefined): string | null {
  const cleaned = String(raw || "").replace(/\s+/g, "").toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

export function normalizeBic(raw: string | null | undefined): string | null {
  const cleaned = String(raw || "").replace(/\s+/g, "").toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

export function isValidFrenchIban(iban: string): boolean {
  const cleaned = iban.replace(/\s/g, "");
  return /^FR\d{25}$/.test(cleaned);
}

export function buildInvoiceFooter(data: OnboardingData): string | null {
  const parts: string[] = [];
  const iban = data.iban.replace(/\s/g, "");
  if (iban) parts.push(`IBAN : ${formatIban(data.iban)}`);
  parts.push(...data.paymentConditions);
  const custom = data.customMention.trim();
  if (custom) parts.push(custom);
  return parts.length ? parts.join("\n") : null;
}

export const INITIAL_ONBOARDING_DATA: OnboardingData = {
  siret: "",
  legalName: "",
  address: "",
  nafCode: "",
  nafLabel: "",
  active: true,
  activityType: "freelance_bnc",
  urssafFrequency: "monthly",
  vatRegime: "franchise",
  structure: "micro",
  logoUrl: null,
  commercialName: "",
  accentColor: "#7C6FE0",
  iban: "",
  paymentConditions: [...DEFAULT_PAYMENT_CONDITIONS],
  customMention: "",
};

export const ACCENT_COLORS = [
  "#7C6FE0",
  "#6CB8F5",
  "#10B981",
  "#F59E0B",
  "#F43F5E",
  "#64748B",
];

export const ACTIVITY_INFO: Record<
  ActivityType,
  { abattement: string; urssaf: string }
> = {
  freelance_bnc: { abattement: "34%", urssaf: "21.2%" },
  artisan_bic: { abattement: "50%", urssaf: "21.2%" },
  commerce: { abattement: "71%", urssaf: "12.3%" },
  liberal: { abattement: "34%", urssaf: "21.2%" },
};

export function deduceActivityFromNaf(nafCode: string): ActivityType {
  const code = (nafCode || "").replace(/\D/g, "");
  const prefix = parseInt(code.slice(0, 2), 10);

  if (isNaN(prefix)) return "freelance_bnc";
  if (prefix >= 45 && prefix <= 47) return "commerce";
  if ((prefix >= 41 && prefix <= 43) || prefix === 95 || prefix === 96) return "artisan_bic";
  if (prefix === 69 || prefix === 86) return "liberal";
  return "freelance_bnc";
}

export function nafToActivityType(nafCode: string): ActivityType | null {
  return deduceActivityFromNaf(nafCode);
}

export function deduceStructureFromJuridique(code: string): CompanyStructure {
  if (!code) return "micro";
  const clean = code.trim();
  // 1000 / 1xxx : Entrepreneur individuel / micro-entreprise
  if (clean.startsWith("1")) return "micro";
  // 5498 : EURL (SARL unipersonnelle) ; 5499 / 54xx : SARL
  if (clean === "5498") return "eurl";
  if (clean === "5499" || clean.startsWith("54")) return "sarl";
  // 5720 : SASU ; 5710 / 57xx : SAS ; 55xx / 56xx : SA et assimilées
  if (clean === "5720") return "sasu";
  if (clean === "5710" || clean.startsWith("57") || clean.startsWith("55") || clean.startsWith("56")) return "sas";
  return "micro";
}
