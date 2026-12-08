import { useState } from "react";
import { Sparkles, Check, Loader2, ShieldCheck, X } from "lucide-react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { useAuth } from "../../contexts/AuthContext";
import {
  STRIPE_PRICE_SOLO_ANNUAL,
  STRIPE_PRICE_SOLO_MONTHLY,
  STRIPE_PRICE_PRO_ANNUAL,
  STRIPE_PRICE_PRO_MONTHLY,
  type BillingCycle,
} from "../../lib/constants";
import { supabase } from "../../lib/supabase";
import { useToast } from "../ui/Toast";
import { BillingToggle } from "./BillingToggle";
import { PLANS_DATA } from "../../lib/plansData";
import { trackBeginCheckout, trackUpgradeClick } from "../../lib/analytics";

export interface UpgradeModalProps {
  open: boolean;
  onClose: () => void;
  feature?: "invoices" | "clients" | "fiscalDashboard" | "reminders" | "exports" | "pdfImport" | "paymentLinks" | "multiCompany" | "aiCopilot";
  title?: string;
  benefit?: string;
  targetPlan?: "solo" | "pro";
}

const FEATURE_CONFIG: Record<
  string,
  {
    badge: string;
    title: string;
    description: string;
    targetPlan: "solo" | "pro";
    highlights: string[];
  }
> = {
  invoices: {
    badge: "Plan Solo ⚡",
    title: "Passez à Solo pour automatiser votre suivi",
    description: "Débloquez les relances automatiques, l'import PDF et 50 demandes par mois à l'assistant IA web.",
    targetPlan: "solo",
    highlights: [
      "Relances automatiques par e-mail (J+7, J+14, J+30)",
      "Importation d'anciennes factures PDF",
      "Assistant IA web : 50 demandes par mois",
    ],
  },
  clients: {
    badge: "Plan Solo ⚡",
    title: "Passez à Solo pour automatiser votre suivi",
    description: "Débloquez les relances automatiques, l'import PDF et 50 demandes par mois à l'assistant IA web.",
    targetPlan: "solo",
    highlights: [
      "Relances automatiques par e-mail (J+7, J+14, J+30)",
      "Importation d'anciennes factures PDF",
      "Réponse par e-mail sous 24 h ouvrées",
    ],
  },
  fiscalDashboard: {
    badge: "Plan Solo ⚡",
    title: "Passez à Solo pour automatiser votre gestion",
    description: "Ajoutez les relances automatiques, l'importation d'anciennes factures PDF et 50 demandes IA web par mois.",
    targetPlan: "solo",
    highlights: [
      "Relances automatiques programmées (J+7, J+14, J+30)",
      "Importation d'anciennes factures PDF",
      "Réponse par e-mail sous 24 h ouvrées",
    ],
  },
  reminders: {
    badge: "Plan Solo ⚡",
    title: "Relances automatiques des impayés",
    description: "En plus des relances manuelles en 1 clic incluses dans Starter, programmez vos relances automatiques J+7, J+14 et J+30.",
    targetPlan: "solo",
    highlights: [
      "Relances programmées et graduées (J+7 amical, J+14 ferme, J+30 formel)",
      "Modèles d'e-mails personnalisables par délai",
      "Intégration automatique de l'indemnité forfaitaire de 40 € B2B",
    ],
  },
  pdfImport: {
    badge: "Plan Solo ⚡",
    title: "Importation d'anciennes factures PDF",
    description: "Importez vos anciennes factures PDF en un glisser-déposer pour reconstituer votre historique et vos plafonds TVA.",
    targetPlan: "solo",
    highlights: [
      "Lecture automatique des champs (client, SIRET, dates, montants)",
      "Ajout immédiat à votre historique annuel et calcul TVA",
      "Inclut aussi les relances automatiques et 50 demandes IA/mois",
    ],
  },
  exports: {
    badge: "Plan Solo ⚡",
    title: "Gestion automatisée et support sous 24 h ouvrées",
    description: "Complétez votre livre des recettes avec les relances automatiques et l'import de factures PDF.",
    targetPlan: "solo",
    highlights: [
      "Relances automatiques par e-mail (J+7, J+14, J+30)",
      "Importation d'anciennes factures PDF",
      "Réponse par e-mail sous 24 h ouvrées",
    ],
  },
  paymentLinks: {
    badge: "Plan Pro ⚡",
    title: "Paiement en ligne par carte bancaire",
    description: "Permettez à vos clients de régler leurs factures en ligne en 1 clic directement avec Stripe Connect.",
    targetPlan: "pro",
    highlights: [
      "Bouton de paiement sécurisé par CB intégré aux factures",
      "Fonds virés directement sur votre compte bancaire",
      "Mise à jour instantanée du statut des factures",
    ],
  },
  multiCompany: {
    badge: "Plan Pro ⚡",
    title: "Gestion multi-activités",
    description: "Gérez plusieurs activités ou structures micro-entrepreneur sous un seul et même abonnement.",
    targetPlan: "pro",
    highlights: [
      "Bascule instantanée entre vos entreprises",
      "Numéros SIRET, coordonnées et identités visuelles séparés",
      "Plafonds fiscaux et statistiques cloisonnés",
    ],
  },
  aiCopilot: {
    badge: "Assistant IA Bylz",
    title: "Passez à la limite supérieure de l'Assistant IA",
    description: "Solo inclut 50 demandes web par mois ; Pro débloque l'assistant IA web en illimité ainsi que WhatsApp (texte et notes vocales).",
    targetPlan: "pro",
    highlights: [
      "Solo (50 €/an) : 50 demandes IA web par mois + relances auto + import PDF",
      "Pro (80 €/an) : assistant IA web illimité + WhatsApp texte et vocal",
      "Paiement en ligne par carte (Stripe Connect) inclus en Pro",
    ],
  },
};

export function UpgradeModal({
  open,
  onClose,
  feature = "invoices",
  title: customTitle,
  benefit: customBenefit,
  targetPlan: customTargetPlan,
}: UpgradeModalProps) {
  const [loading, setLoading] = useState(false);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("annual");
  const [selectedPlanOverride, setSelectedPlanOverride] = useState<"solo" | "pro" | null>(null);
  const { toast } = useToast();
  const { profile } = useAuth();
  const isTrialEligible = !profile?.trial_used && !profile?.stripe_subscription_id;

  const config = FEATURE_CONFIG[feature] || FEATURE_CONFIG.invoices;
  const targetPlan = selectedPlanOverride || customTargetPlan || config.targetPlan;
  const planTitle = targetPlan === "pro" ? "Plan Pro ⚡" : "Plan Solo ⚡";

  const priceId =
    targetPlan === "pro"
      ? billingCycle === "annual"
        ? STRIPE_PRICE_PRO_ANNUAL
        : STRIPE_PRICE_PRO_MONTHLY
      : billingCycle === "annual"
      ? STRIPE_PRICE_SOLO_ANNUAL
      : STRIPE_PRICE_SOLO_MONTHLY;

  const handleUpgrade = async () => {
    const planValue = targetPlan === "pro"
      ? (billingCycle === "annual" ? 80 : 12.9)
      : (billingCycle === "annual" ? 50 : 8.9);
    trackUpgradeClick(targetPlan, "upgrade_modal_checkout");
    trackBeginCheckout(targetPlan, billingCycle, planValue);
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("stripe-checkout", {
        body: { priceId },
      });

      if (error) {
        let msg = error.message;
        try {
          if ((error as any).context && typeof (error as any).context.json === "function") {
            const body = await (error as any).context.json();
            if (body?.error) msg = body.error;
          }
        } catch {}
        throw new Error(msg || "Impossible de créer la session de paiement.");
      }

      if (!data?.url) {
        throw new Error("Impossible de créer la session de paiement.");
      }

      window.location.href = data.url;
    } catch (err: any) {
      console.error("Upgrade checkout error:", err);
      toast(err.message || "Une erreur est survenue lors de la redirection vers Stripe.", "danger");
      setLoading(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose}>
      <div className="space-y-4">
        {/* Header with badge & close */}
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-pill bg-primary/10 border border-primary/20 text-primary text-[11px] font-black tracking-wide uppercase">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{config.badge || planTitle}</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-muted hover:text-text hover:bg-surface-hover transition-colors cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Title & Description */}
        <div className="space-y-1.5">
          <h3 className="text-xl font-extrabold text-text tracking-tight">
            {customTitle || config.title}
          </h3>
          <p className="text-xs sm:text-sm text-muted leading-relaxed">
            {customBenefit || config.description}
          </p>
        </div>

        
        {/* Plan Comparison Table / Tiers */}
        <div className="grid grid-cols-3 gap-2 text-center text-xs py-2 border-y border-border">
          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
            <p className="font-bold text-slate-800">Starter</p>
            <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">0 €</p>
            <p className="text-[10px] text-slate-500 mt-1">Illimité · 10 IA / m</p>
          </div>
          <div className={`p-2 rounded-lg border cursor-pointer transition-all ${targetPlan === "solo" ? "bg-blue-50 border-blue-600 shadow-sm" : "bg-surface border-border"}`}
               onClick={() => setSelectedPlanOverride("solo")}>
            <p className="font-bold text-blue-700">Solo ★</p>
            <p className="text-[11px] text-blue-700 tabular-nums font-bold mt-0.5">4,17 € / m</p>
            <p className="text-[10px] text-slate-600 mt-1">Relances · PDF · 50 IA</p>
          </div>
          <div className={`p-2 rounded-lg border cursor-pointer transition-all ${targetPlan === "pro" ? "bg-amber-50 border-amber-600 shadow-sm" : "bg-surface border-border"}`}
               onClick={() => setSelectedPlanOverride("pro")}>
            <p className="font-bold text-amber-700">Pro ⚡</p>
            <p className="text-[11px] text-amber-700 tabular-nums font-bold mt-0.5">6,67 € / m</p>
            <p className="text-[10px] text-slate-600 mt-1">IA/WhatsApp · Stripe</p>
          </div>
        </div>

        {/* Pricing Card */}
        <div className="bg-surface-hover/40 rounded-2xl p-4 border border-border/80 space-y-3">
          <BillingToggle billingCycle={billingCycle} onChange={setBillingCycle} />

          <div className="text-center pt-1">
            <div className="flex items-baseline justify-center gap-1.5">
              <span className="text-3xl sm:text-4xl font-black text-text tracking-tight">
                {billingCycle === "annual"
                  ? targetPlan === "pro" ? `${PLANS_DATA.pro.pricing.annualTotal} €` : `${PLANS_DATA.solo.pricing.annualTotal} €`
                  : targetPlan === "pro" ? `${PLANS_DATA.pro.pricing.monthlyPrice.toFixed(2).replace(".", ",")} €` : `${PLANS_DATA.solo.pricing.monthlyPrice.toFixed(2).replace(".", ",")} €`}
              </span>
              <span className="text-xs font-bold text-muted uppercase">/ {billingCycle === "annual" ? "an" : "mois"}</span>
            </div>
            <p className="text-xs text-muted mt-1 font-medium">
              {billingCycle === "annual"
                ? targetPlan === "pro"
                  ? `(soit ${PLANS_DATA.pro.pricing.annualMonthlyEquivFormatted} / mois • ${PLANS_DATA.pro.pricing.annualSavingsFormatted} d'économie)`
                  : `(soit ${PLANS_DATA.solo.pricing.annualMonthlyEquivFormatted} / mois • ${PLANS_DATA.solo.pricing.annualSavingsFormatted} d'économie)`
                : "Facturation mensuelle sans engagement"}
            </p>
          </div>
        </div>

        {/* Feature Highlights */}
        <div className="space-y-2 py-1">
          {config.highlights.map((item, idx) => (
            <div key={idx} className="flex items-start gap-2.5 text-xs text-text font-medium">
              <Check className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
              <span className="leading-snug">{item}</span>
            </div>
          ))}
        </div>

        {/* Trial Guarantee Note */}
        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-semibold justify-center text-center">
          <ShieldCheck className="w-4 h-4 flex-shrink-0" />
          <span>
            {isTrialEligible
              ? "14 jours d'essai gratuit (0 € prélevé aujourd'hui) • Sans engagement • Résiliable à tout moment depuis vos paramètres"
              : "Paiement immédiat via Stripe, résiliable à tout moment depuis vos paramètres"}
          </span>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5 pt-2">
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={loading}
            className="w-full sm:w-auto text-xs"
          >
            Plus tard
          </Button>
          <Button
            onClick={handleUpgrade}
            disabled={loading}
            className="w-full sm:w-auto bylz-glow-cta font-black text-xs sm:text-sm py-2.5 px-5 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Redirection vers Stripe...
              </>
            ) : isTrialEligible ? (
              "Commencer les 14 jours gratuits"
            ) : (
              `Passer au plan ${targetPlan === "pro" ? "Pro" : "Solo"}`
            )}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
