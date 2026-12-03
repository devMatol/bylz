import {
  LayoutDashboard,
  FileText,
  Receipt,
  Users,
  BookOpen,
  Landmark,
  Settings,
  BookMarked,
  Bot,
  BellRing,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  label: string;
  path: string;
  icon: LucideIcon;
  requiredPlan?: "solo" | "pro";
  badge?: string;
};

export const NAV_ITEMS: NavItem[] = [
  { label: "Tableau de bord", path: "/dashboard", icon: LayoutDashboard },
  { label: "Devis", path: "/quotes", icon: FileText },
  { label: "Factures", path: "/invoices", icon: Receipt },
  { label: "Assistant IA", path: "/assistant", icon: Bot, requiredPlan: "pro", badge: "PRO" },
  { label: "Banque", path: "/bank", icon: Landmark, requiredPlan: "pro", badge: "PRO" },
  { label: "Relances", path: "/reminders", icon: BellRing, requiredPlan: "solo", badge: "SOLO" },
  { label: "Livre des recettes", path: "/livre-recettes", icon: BookMarked },
  { label: "Clients", path: "/clients", icon: Users },
  { label: "Catalogue", path: "/catalog", icon: BookOpen },
  { label: "Déclarations", path: "/urssaf", icon: Landmark, requiredPlan: "solo", badge: "SOLO" },
  { label: "Paramètres", path: "/settings", icon: Settings },
];

export const PLAN_LABELS: Record<string, string> = {
  starter: "STARTER",
  solo: "SOLO ⚡",
  pro: "PRO",
};

export type BillingCycle = "annual" | "monthly";

export const STRIPE_PRICE_SOLO_ANNUAL = "price_SOLO_ANNUAL_50";
export const STRIPE_PRICE_SOLO_MONTHLY = "price_SOLO_MONTHLY_890";
export const STRIPE_PRICE_PRO_ANNUAL = "price_PRO_ANNUAL_75";
export const STRIPE_PRICE_PRO_MONTHLY = "price_PRO_MONTHLY_1290";

export const STRIPE_PRICE_SOLO = STRIPE_PRICE_SOLO_ANNUAL;
export const STRIPE_PRICE_PRO = STRIPE_PRICE_PRO_ANNUAL;

export const PRICE_TO_PLAN: Record<string, "solo" | "pro"> = {
  [STRIPE_PRICE_SOLO_ANNUAL]: "solo",
  [STRIPE_PRICE_SOLO_MONTHLY]: "solo",
  [STRIPE_PRICE_PRO_ANNUAL]: "pro",
  [STRIPE_PRICE_PRO_MONTHLY]: "pro",
  price_1TvYmr2X0yCzQQsNrPbSS9NC: "solo",
  price_1TvYnW2X0yCzQQsN930PPkgJ: "pro",
};

export const PLAN_PRICES = {
  starter: { annual: 0, monthly: 0, annualMonthlyEquiv: "0 €" },
  solo: { annual: 50, monthly: 8.9, annualMonthlyEquiv: "4,17 €" },
  pro: { annual: 80, monthly: 12.9, annualMonthlyEquiv: "6,67 €" },
};

export const STATUS_LABELS: Record<string, string> = {
  draft: "Brouillon",
  sent: "Envoyé",
  accepted: "Accepté",
  refused: "Refusé",
  pending: "En attente",
  late: "En retard",
  paid: "Payé",
  partially_paid: "Partiellement payée",
  rejected: "Rejeté",
  none: "Aucun",
  submitted: "Soumis",
  delivered: "Livré",
  received: "Reçu",
  confirmed: "Confirmé",
  error: "Erreur",
};

const envBotNumber =
  (typeof import.meta !== "undefined" && (import.meta as Record<string, any>)?.env?.VITE_WHATSAPP_BOT_NUMBER) ||
  (typeof globalThis !== "undefined" && (globalThis as Record<string, any>)?.process?.env?.VITE_WHATSAPP_BOT_NUMBER) ||
  "33939202435";
export const WHATSAPP_BOT_NUMBER = String(envBotNumber).replace(/\D/g, "");
export const WHATSAPP_BOT_LINK = `https://wa.me/${WHATSAPP_BOT_NUMBER}?text=Bonjour%20Bylz%20Copilot`;

export {
  VAT_THRESHOLDS_2026,
  getVatThresholds,
  MICRO_CA_CEILINGS_2026,
  getMicroCaCeiling,
  INCOME_TAX_BRACKETS_2026,
  URSSAF_RATES_2026,
  getUrssafConfig,
  calculateUrssafContribution,
  type VatActivityType,
  type UrssafActivityKey,
} from "./fiscalRates.ts";
