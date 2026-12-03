import { supabase } from "./supabase.ts";
import type { PlanType, Plan } from "../types/database";

export interface PlanFeatureLimits {
  invoicesPerMonth: number | null; // null = unlimited
  maxClients: number | null; // null = unlimited
  aiWebRequestsPerMonth: number | null; // 10 Starter, 50 Solo, null = unlimited Pro
  whatsAppInvoicesPerMonth: number | null; // null = unlimited, 0 = disabled
  fiscalDashboard: boolean;
  manualReminders: boolean;
  reminders: boolean; // Relances automatiques J+7 / J+14 / J+30
  exports: boolean;
  pdfImport: boolean;
  priorityEmailSupport: boolean;
  paymentLinks: boolean;
  multiCompany: boolean;
}

export interface AiWebUsage {
  used: number;
  limit: number | null;
  remaining: number | null;
  monthKey?: string;
}

export type FeatureKey = keyof PlanFeatureLimits;

export function isWhatsAppStarterEnabled(): boolean {
  const envProcess = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (envProcess && "VITE_WHATSAPP_STARTER_ENABLED" in envProcess) {
    return envProcess.VITE_WHATSAPP_STARTER_ENABLED === "true";
  }
  try {
    return (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_WHATSAPP_STARTER_ENABLED === "true";
  } catch {
    return false;
  }
}

export const DEFAULT_PLAN_LIMITS: Record<PlanType, PlanFeatureLimits> = {
  starter: {
    invoicesPerMonth: null,
    maxClients: null,
    aiWebRequestsPerMonth: 10,
    get whatsAppInvoicesPerMonth(): number {
      return isWhatsAppStarterEnabled() ? 3 : 0;
    },
    fiscalDashboard: true,
    manualReminders: true,
    reminders: false,
    exports: true,
    pdfImport: false,
    priorityEmailSupport: false,
    paymentLinks: false,
    multiCompany: false,
  },
  solo: {
    invoicesPerMonth: null,
    maxClients: null,
    aiWebRequestsPerMonth: 50,
    whatsAppInvoicesPerMonth: 0,
    fiscalDashboard: true,
    manualReminders: true,
    reminders: true,
    exports: true,
    pdfImport: true,
    priorityEmailSupport: true,
    paymentLinks: false,
    multiCompany: false,
  },
  pro: {
    invoicesPerMonth: null,
    maxClients: null,
    aiWebRequestsPerMonth: null,
    whatsAppInvoicesPerMonth: null,
    fiscalDashboard: true,
    manualReminders: true,
    reminders: true,
    exports: true,
    pdfImport: true,
    priorityEmailSupport: true,
    paymentLinks: true,
    multiCompany: true,
  },
};

// In-memory cache for dynamic plans fetched from DB
let dynamicPlanCache: Record<string, PlanFeatureLimits> | null = null;
let rawPlansCache: Plan[] | null = null;

export async function loadPlansFromDB(): Promise<Plan[]> {
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (!sessData?.session) {
      return [];
    }
    const { data, error } = await supabase.from("plans").select("*").eq("is_active", true);
    if (error || !data || data.length === 0) {
      return [];
    }
    const plansList = data as Plan[];
    rawPlansCache = plansList;

    const cache: Record<string, PlanFeatureLimits> = {};
    for (const p of plansList) {
      const feat = (p.features || {}) as Record<string, unknown>;
      const fallback = DEFAULT_PLAN_LIMITS[p.key] ?? DEFAULT_PLAN_LIMITS.starter;
      const isMigrated = feat.lot17Migrated === true;

      if (!isMigrated) {
        // Tant que la migration SQL Lot 17 n'est pas appliquée en base, conserver les droits Lot 17
        cache[p.key] = fallback;
        continue;
      }

      const whatsAppLimit = typeof feat.whatsAppInvoicesPerMonth === "number"
        ? (feat.whatsAppInvoicesPerMonth as number)
        : fallback.whatsAppInvoicesPerMonth;
      const aiWebLimit = feat.aiWebRequestsPerMonth === null
        ? null
        : typeof feat.aiWebRequestsPerMonth === "number"
        ? (feat.aiWebRequestsPerMonth as number)
        : fallback.aiWebRequestsPerMonth;

      cache[p.key] = {
        invoicesPerMonth: p.invoice_limit ?? fallback.invoicesPerMonth,
        maxClients: p.client_limit ?? fallback.maxClients,
        aiWebRequestsPerMonth: aiWebLimit,
        whatsAppInvoicesPerMonth: whatsAppLimit,
        fiscalDashboard: feat.fiscalDashboard !== undefined ? !!feat.fiscalDashboard : fallback.fiscalDashboard,
        manualReminders: feat.manualReminders !== undefined ? !!feat.manualReminders : fallback.manualReminders,
        reminders: feat.reminders !== undefined ? !!feat.reminders : fallback.reminders,
        exports: feat.exports !== undefined ? !!feat.exports : fallback.exports,
        pdfImport: feat.pdfImport !== undefined ? !!feat.pdfImport : fallback.pdfImport,
        priorityEmailSupport: feat.priorityEmailSupport !== undefined ? !!feat.priorityEmailSupport : fallback.priorityEmailSupport,
        paymentLinks: feat.paymentLinks !== undefined ? !!feat.paymentLinks : fallback.paymentLinks,
        multiCompany: feat.multiCompany !== undefined ? !!feat.multiCompany : fallback.multiCompany,
      };
    }
    dynamicPlanCache = cache;
    return plansList;
  } catch (err) {
    console.error("Failed to load dynamic plans:", err);
    return [];
  }
}

export function invalidatePlanCache(): void {
  dynamicPlanCache = null;
  rawPlansCache = null;
}

export function getRawPlansCache(): Plan[] | null {
  return rawPlansCache;
}

export function getPlanLimits(plan: PlanType | undefined | null): PlanFeatureLimits {
  const pKey = plan ?? "starter";
  if (dynamicPlanCache && dynamicPlanCache[pKey]) {
    return dynamicPlanCache[pKey];
  }
  // Trigger background fetch if cache is null
  if (!dynamicPlanCache) {
    void loadPlansFromDB();
  }
  return DEFAULT_PLAN_LIMITS[pKey] ?? DEFAULT_PLAN_LIMITS.starter;
}

export function canUseFeature(
  plan: PlanType | undefined | null,
  feature: FeatureKey
): boolean {
  const limits = getPlanLimits(plan);
  const val = limits[feature];
  if (typeof val === "boolean") return val;
  if (feature === "aiWebRequestsPerMonth") {
    return val === null || (typeof val === "number" && val > 0);
  }
  return val === null; // null means unlimited/enabled
}

export async function getAiWebUsage(companyId: string, plan: PlanType | undefined | null): Promise<AiWebUsage> {
  const limits = getPlanLimits(plan);
  const fallbackLimit = limits.aiWebRequestsPerMonth;
  try {
    const { data, error } = await supabase.rpc("get_ai_web_usage", {
      p_company_id: companyId,
    });
    if (!error && Array.isArray(data) && data[0]) {
      const row = data[0] as { used: number; monthly_limit: number | null; remaining: number | null; month_key?: string };
      return {
        used: Number(row.used ?? 0),
        limit: row.monthly_limit ?? fallbackLimit,
        remaining: row.remaining,
        monthKey: row.month_key,
      };
    }
  } catch {
    // Repli silencieux si la RPC n'est pas encore déployée en base
  }
  return {
    used: 0,
    limit: fallbackLimit,
    remaining: fallbackLimit,
  };
}

/**
 * Counts non-draft invoices emitted by the company in the current calendar month
 */
export async function countEmittedInvoicesThisMonth(companyId: string): Promise<number> {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).toISOString();

  const { count, error } = await supabase
    .from("invoices")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .neq("status", "draft")
    .gte("created_at", startOfMonth)
    .lte("created_at", endOfMonth);

  if (error) {
    console.error("Error counting emitted invoices:", error);
    return 0;
  }
  return count ?? 0;
}

/**
 * Counts total active clients belonging to the company
 */
export async function countActiveClients(companyId: string): Promise<number> {
  const { count, error } = await supabase
    .from("clients")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId);

  if (error) {
    console.error("Error counting active clients:", error);
    return 0;
  }
  return count ?? 0;
}
