import { useState, useCallback } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { SEO } from "../components/seo/SEO";
import { Step1Company } from "../components/onboarding/Step1Company";
import {
  INITIAL_ONBOARDING_DATA,
  buildInvoiceFooter,
  normalizeIban,
  type OnboardingData,
} from "../lib/onboarding";
import { setCompanyUrssafPreference, toDbUrssafFrequency } from "../lib/urssafChoice";
import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../lib/supabase";
import { useToast } from "../components/ui/Toast";
import { migrateGuestDraft } from "../lib/api";
import { STRIPE_PRICE_SOLO_ANNUAL, STRIPE_PRICE_SOLO_MONTHLY, STRIPE_PRICE_PRO_ANNUAL, STRIPE_PRICE_PRO_MONTHLY } from "../lib/constants";
import { trackEvent } from "../lib/analytics";

export function OnboardingPage() {
  const { user, refreshProfile } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [data, setData] = useState<OnboardingData>(INITIAL_ONBOARDING_DATA);

  const update = useCallback((patch: Partial<OnboardingData>) => {
    setData((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSubmit = useCallback(async () => {
    if (!user) return;
    const siretDigits = data.siret.replace(/\s/g, "");
    const siren = siretDigits.slice(0, 9);
    const insert = {
      user_id: user.id,
      siret: siretDigits,
      siren,
      legal_name: data.legalName,
      commercial_name: data.commercialName || null,
      address: data.address,
      naf_code: data.nafCode || null,
      activity_type: data.activityType,
      urssaf_frequency: toDbUrssafFrequency(data.urssafFrequency),
      logo_url: data.logoUrl,
      accent_color: data.accentColor,
      invoice_footer: buildInvoiceFooter(data),
      iban: normalizeIban(data.iban),
      bank_account_holder: data.legalName || null,
      vat_regime: data.vatRegime,
      structure: data.structure,
      default_payment_terms: "30d" as const,
      phone: (user.user_metadata?.phone as string) || null,
    };
    // Update if company already exists for user, otherwise insert
    const { data: existingComps } = await supabase
      .from("companies")
      .select("id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1);

    const existingComp = existingComps?.[0];

    let companyId: string | null = null;

    if (existingComp) {
      const { data: updatedComp, error: updateErr } = await supabase
        .from("companies")
        .update(insert)
        .eq("id", existingComp.id)
        .select("id")
        .single();

      if (updateErr) {
        toast(updateErr.message || "Erreur lors de la mise à jour de l'entreprise", "danger");
        return;
      }
      companyId = updatedComp?.id;
    } else {
      const { data: insertedComp, error: insertErr } = await supabase
        .from("companies")
        .insert(insert)
        .select("id")
        .single();

      if (insertErr) {
        toast(insertErr.message || "Erreur lors de la création de l'entreprise", "danger");
        return;
      }
      companyId = insertedComp?.id;
    }

    if (companyId) {
      setCompanyUrssafPreference(companyId, data.urssafFrequency);
    }

    let targetInvoiceId: string | null = null;
    const hasGuestDraft = searchParams.get("guest") === "true" || !!localStorage.getItem("bylz-guest-draft");
    if (hasGuestDraft && companyId) {
      try {
        const invoiceId = await migrateGuestDraft(companyId);
        if (invoiceId) {
          targetInvoiceId = invoiceId;
        }
      } catch (err) {
        console.error("Migration error:", err);
      }
    }

    await refreshProfile();
    trackEvent("onboarding_completed", {
      structure: data.structure,
      activity_type: data.activityType,
      is_guest: searchParams.get("guest") === "true",
    });
    toast("Profil entreprise configuré avec succès !", "success");

    
    const presPlan = searchParams.get("plan") || localStorage.getItem("bylz-preselected-plan");
    const presBilling = (searchParams.get("billing") || localStorage.getItem("bylz-preselected-billing") || "annual") as "monthly" | "annual";

    if (presPlan === "solo" || presPlan === "pro") {
      localStorage.removeItem("bylz-preselected-plan");
      localStorage.removeItem("bylz-preselected-billing");
      const priceId = presPlan === "pro"
        ? (presBilling === "annual" ? STRIPE_PRICE_PRO_ANNUAL : STRIPE_PRICE_PRO_MONTHLY)
        : (presBilling === "annual" ? STRIPE_PRICE_SOLO_ANNUAL : STRIPE_PRICE_SOLO_MONTHLY);

      try {
        const { data: checkoutData } = await supabase.functions.invoke("stripe-checkout", {
          body: { priceId },
        });
        if (checkoutData?.url) {
          window.location.href = checkoutData.url;
          return;
        }
      } catch (checkoutErr) {
        console.error("Auto checkout error:", checkoutErr);
      }
    }

    if (targetInvoiceId) {
      if (targetInvoiceId === "new") {
        navigate("/invoices/new?from_draft=true&notice=client_check", { replace: true });
      } else {
        navigate(`/invoices/${targetInvoiceId}?notice=client_check`, { replace: true });
      }
    } else {
      navigate("/invoices", { replace: true });
    }
  }, [user, data, refreshProfile, searchParams, navigate, toast]);

  return (
    <>
      <SEO title="Configuration de votre entreprise | Bylz" noindex={true} />
      <Step1Company data={data} update={update} onNext={handleSubmit} />
    </>
  );
}
