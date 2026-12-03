/**
 * prepared_server_quota.ts
 *
 * Contrôle des quotas serveur (NON DÉPLOYÉ sans validation) :
 * - Assistant IA Web : Starter 10 demandes/mois, Solo 50 demandes/mois, Pro illimité
 * - Assistant WhatsApp (texte et vocal) : réservé au Plan Pro (sauf flag explicite)
 */

import type { SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";

export interface QuotaCheckResult {
  allowed: boolean;
  count: number;
  limit: number | null;
  remaining?: number | null;
  errorMessage?: string;
}

export async function checkWebAiMonthlyQuota(
  adminClient: SupabaseClient,
  companyId: string,
  ownerPlan: string,
  isAdmin: boolean
): Promise<QuotaCheckResult> {
  try {
    const { data, error } = await adminClient.rpc("consume_ai_web_request", {
      p_company_id: companyId,
    });

    if (!error && Array.isArray(data) && data[0]) {
      const row = data[0] as {
        allowed: boolean;
        used: number;
        monthly_limit: number | null;
        remaining: number | null;
      };
      if (!row.allowed) {
        const limitLabel = row.monthly_limit ?? (ownerPlan === "solo" ? 50 : 10);
        const upgradeTarget =
          ownerPlan === "solo"
            ? "passez au Plan Pro (illimité sur le web et WhatsApp)"
            : "passez au Plan Solo (50 demandes/mois) ou au Plan Pro (illimité)";
        return {
          allowed: false,
          count: Number(row.used ?? limitLabel),
          limit: limitLabel,
          remaining: 0,
          errorMessage: `Limite mensuelle atteinte : vous avez utilisé vos ${limitLabel} demandes à l'assistant IA web ce mois-ci. Pour continuer, ${upgradeTarget}.`,
        };
      }
      return {
        allowed: true,
        count: Number(row.used ?? 0),
        limit: row.monthly_limit,
        remaining: row.remaining,
      };
    }
  } catch (err) {
    console.warn("[AI WEB QUOTA] Repli temporaire (migration SQL en attente) :", err);
  }

  // Repli sûr avant migration SQL : respecte au moins la règle par plan
  const isPro = ownerPlan === "pro" || ownerPlan === "unlimited" || ownerPlan === "admin" || isAdmin;
  if (isPro) {
    return { allowed: true, count: 0, limit: null, remaining: null };
  }
  const fallbackLimit = ownerPlan === "solo" ? 50 : 10;
  return { allowed: true, count: 0, limit: fallbackLimit, remaining: fallbackLimit };
}

/**
 * Vérifie côté serveur si une entreprise peut utiliser l'assistant WhatsApp.
 */
export async function checkWhatsAppMonthlyQuota(
  adminClient: SupabaseClient,
  companyId: string,
  ownerPlan: string,
  isAdmin: boolean
): Promise<QuotaCheckResult> {
  // 1. Pro, unlimited ou admins : WhatsApp texte et vocal illimité
  if (ownerPlan === "pro" || ownerPlan === "unlimited" || (isAdmin && ownerPlan !== "starter" && ownerPlan !== "solo")) {
    return { allowed: true, count: 0, limit: null };
  }

  const starterWhatsAppEnabled = Deno.env.get("WHATSAPP_STARTER_ENABLED") === "true";

  // 2. Solo (ou Starter sans flag explicite) : WhatsApp réservé à l'offre Pro
  if (ownerPlan === "solo" || !starterWhatsAppEnabled) {
    return {
      allowed: false,
      count: 0,
      limit: 0,
      errorMessage:
        "L'assistant sur WhatsApp (texte et vocal) est inclus dans le Plan Pro (80 €/an ou 12,90 €/mois). L'assistant IA reste accessible depuis l'application web sur https://bylz.fr/assistant.",
    };
  }

  // 3. Fallback historique uniquement si WHATSAPP_STARTER_ENABLED=true
  const now = new Date();
  const startOfMonth = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1)).toISOString();

  const { count, error } = await adminClient
    .from("invoices")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .eq("created_via", "whatsapp")
    .gte("created_at", startOfMonth);

  if (error) {
    console.error("[WHATSAPP QUOTA] Erreur lors du comptage mensuel :", error);
    return { allowed: true, count: 0, limit: 3 };
  }

  const currentCount = count || 0;
  if (currentCount >= 3) {
    return {
      allowed: false,
      count: currentCount,
      limit: 3,
      errorMessage:
        "Limite mensuelle WhatsApp atteinte sur le plan Starter. Créez vos factures sur https://bylz.fr/invoices ou passez au Plan Pro.",
    };
  }

  return {
    allowed: true,
    count: currentCount,
    limit: 3,
  };
}
