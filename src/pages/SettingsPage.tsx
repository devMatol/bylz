import { useEffect, useState, useCallback, type FormEvent } from "react";
import { useSearchParams, Link } from "react-router-dom";
import {
  CreditCard,
  Clock,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
  Check,
  Zap,
  Lock,
  Loader2,
  Building,
  Upload,
  Palette,
  Trash2,
  Landmark,
  Bot,
} from "lucide-react";
import { PageContainer } from "../components/layout/PageContainer";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Badge } from "../components/ui/Badge";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/ui/Toast";
import { trackCheckoutSuccess } from "../lib/analytics";
import { supabase } from "../lib/supabase";
import { BillingToggle } from "../components/shared/BillingToggle";
import { cn } from "../lib/utils";
import { PLANS_DATA } from "../lib/plansData";
import {
  PLAN_LABELS,
  PLAN_PRICES,
  STRIPE_PRICE_SOLO_ANNUAL,
  STRIPE_PRICE_SOLO_MONTHLY,
  STRIPE_PRICE_PRO_ANNUAL,
  STRIPE_PRICE_PRO_MONTHLY,
  type BillingCycle,
} from "../lib/constants";
import { Input } from "../components/ui/Input";
import { Select } from "../components/ui/Select";
import type { CompanyStructure, VatOption } from "../types/database";

function formatSiret(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const groups = [];
  if (digits.length > 0) groups.push(digits.slice(0, 3));
  if (digits.length > 3) groups.push(digits.slice(3, 6));
  if (digits.length > 6) groups.push(digits.slice(6, 9));
  if (digits.length > 9) groups.push(digits.slice(9, 14));
  return groups.join(" ");
}
import { UpgradeModal } from "../components/shared/UpgradeModal";
import { ComplianceSection } from "../components/settings/ComplianceSection";
import { FactPulseReceptionSection } from "../components/settings/FactPulseReceptionSection";
import { AutoRemindersSection } from "../components/settings/AutoRemindersSection";
import { BankSyncSection } from "../components/settings/BankSyncSection";
import { PushNotificationToggle } from "../components/pwa/PushNotificationToggle";
import { WhatsAppCopilotSection } from "../components/settings/WhatsAppCopilotSection";
import { canUseFeature, type FeatureKey } from "../lib/planLimits";
import {
  ACCENT_COLORS,
  deduceStructureFromJuridique,
  formatIban,
  normalizeIban,
  normalizeBic,
} from "../lib/onboarding";
import { lookupCompanyBySiretOrSiren } from "../lib/siretLookup";
import {
  isSocietyStructure,
  resolveCompanyUrssafOption,
  setCompanyUrssafPreference,
  toDbUrssafFrequency,
  type UrssafFrequencyOption,
} from "../lib/urssafChoice";
import { trackBeginCheckout, trackPurchase } from "../lib/analytics";

interface ConnectStatus {
  hasAccount: boolean;
  chargesEnabled: boolean;
  detailsSubmitted?: boolean;
  payoutsEnabled?: boolean;
}

interface FeatureLockWrapperProps {
  children: React.ReactNode;
  feature: FeatureKey;
  title: string;
  description: string;
}

function FeatureLockWrapper({ children, feature, title, description }: FeatureLockWrapperProps) {
  const { profile } = useAuth();
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const isLocked = !canUseFeature(profile?.plan, feature);

  if (!isLocked) {
    return <>{children}</>;
  }

  return (
    <Card className="p-6 relative overflow-hidden bg-surface-elevated/30 border-dashed">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center flex-shrink-0">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-md font-bold text-text">{title}</h3>
            <p className="text-xs text-muted max-w-xl">{description}</p>
          </div>
        </div>

        <Button onClick={() => setUpgradeModalOpen(true)} className="whitespace-nowrap">
          Débloquer avec Pro
        </Button>
      </div>

      <UpgradeModal
        open={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        feature={feature === "paymentLinks" ? "paymentLinks" : feature === "aiWebRequestsPerMonth" ? "aiCopilot" : "exports"}
        targetPlan={feature === "paymentLinks" ? "pro" : "solo"}
      />
    </Card>
  );
}

export function SettingsPage() {
  const { user, profile, company, refreshProfile } = useAuth();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [siret, setSiret] = useState("");
  const [legalName, setLegalName] = useState("");
  const [commercialName, setCommercialName] = useState("");
  const [address, setAddress] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [city, setCity] = useState("");
  const [structure, setStructure] = useState<CompanyStructure>("micro");
  const [activityType, setActivityType] = useState<"freelance_bnc" | "artisan_bic" | "commerce" | "liberal">("freelance_bnc");
  const [urssafFrequency, setUrssafFrequency] = useState<UrssafFrequencyOption>("monthly");
  const [vatRegime, setVatRegime] = useState<"franchise" | "vat">("franchise");
  const [vatOption, setVatOption] = useState<VatOption>("non_renseigne");
  const [previousCa, setPreviousCa] = useState<string>("0");
  const [savingCompany, setSavingCompany] = useState(false);
  const [searchingSiret, setSearchingSiret] = useState(false);

  const [bankAccountHolder, setBankAccountHolder] = useState("");
  const [iban, setIban] = useState("");
  const [bic, setBic] = useState("");
  const [savingBank, setSavingBank] = useState(false);

  const [logoUrl, setLogoUrl] = useState("");
  const [accentColor, setAccentColor] = useState("#2563EB");
  const [invoiceFooter, setInvoiceFooter] = useState("");
  const [savingDesign, setSavingDesign] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);

  const [billingCycle, setBillingCycle] = useState<BillingCycle>("annual");
  const [loadingCheckout, setLoadingCheckout] = useState<string | null>(null);
  const [loadingPortal, setLoadingPortal] = useState(false);

  const [connectStatus, setConnectStatus] = useState<ConnectStatus | null>(null);
  const [loadingConnect, setLoadingConnect] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);

  useEffect(() => {
    if (searchParams.get("checkout") === "success") {
      trackCheckoutSuccess(profile?.plan || "solo");
      toast("Abonnement activé avec succès !", "success");
    }
  }, [searchParams, profile?.plan, toast]);

  const activeTab = searchParams.get("tab") || (searchParams.get("focus") === "company" ? "company" : "company");

  const setTab = (t: string) => {
    const newParams = new URLSearchParams(searchParams);
    newParams.set("tab", t);
    newParams.delete("focus");
    setSearchParams(newParams, { replace: true });
  };

  useEffect(() => {
    if (company) {
      setSiret(formatSiret(company.siret || ""));
      setLegalName(company.legal_name || "");
      setCommercialName(company.commercial_name || "");
      setAddress(company.address || "");
      setPostalCode(company.postal_code || "");
      setCity(company.city || "");
      setStructure(company.structure || "micro");
      setActivityType(company.activity_type || "freelance_bnc");
      setUrssafFrequency(resolveCompanyUrssafOption(company));
      setVatRegime(company.vat_regime || "franchise");
      setVatOption(company.vat_option || "non_renseigne");
      setPreviousCa((company.previous_ca || 0).toString());
      setBankAccountHolder(company.bank_account_holder || company.legal_name || "");
      setIban(formatIban(company.iban || ""));
      setBic((company.bic || "").toUpperCase());
      setLogoUrl(company.logo_url || "");
      setAccentColor(company.accent_color && company.accent_color !== "#7C6FE0" ? company.accent_color : "#2563EB");
      setInvoiceFooter(company.invoice_footer || "");
    }
  }, [company]);

  const fetchConnectStatus = useCallback(async () => {
    if (!company?.stripe_connect_account_id) {
      setConnectStatus({ hasAccount: false, chargesEnabled: false });
      return;
    }
    setLoadingStatus(true);
    try {
      const { data, error } = await supabase.functions.invoke("get-connect-status");
      if (error) throw error;
      setConnectStatus(data as ConnectStatus);
    } catch (err: any) {
      console.error("Error fetching connect status:", err);
    } finally {
      setLoadingStatus(false);
    }
  }, [company?.stripe_connect_account_id]);

  useEffect(() => {
    fetchConnectStatus();
  }, [fetchConnectStatus]);

  useEffect(() => {
    if (searchParams.get("checkout") === "success") {
      const plan = profile?.plan === "pro" ? "pro" : "solo";
      const value = plan === "pro" ? 80 : 50;
      trackPurchase(plan, value);
      toast("Félicitations ! Votre abonnement est activé. Bienvenue sur Bylz !", "success");
      void refreshProfile();
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("checkout");
      setSearchParams(newParams, { replace: true });
    }
  }, [searchParams, profile?.plan, refreshProfile, setSearchParams, toast]);

  const handleOpenPortal = async () => {
    setLoadingPortal(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-portal-session");
      if (error || !data?.url) {
        throw new Error(error?.message || "Impossible d'ouvrir le portail client Stripe.");
      }
      window.location.href = data.url;
    } catch (err: any) {
      toast(err.message || "Erreur lors de l'accès au portail de gestion d'abonnement.", "danger");
      setLoadingPortal(false);
    }
  };

  const handleCheckout = async (priceId: string) => {
    const isPro = priceId.includes("PRO") || priceId.includes("pro");
    const isAnnual = priceId.includes("ANNUAL") || priceId.includes("annual");
    const plan = isPro ? "pro" : "solo";
    const cycle = isAnnual ? "annual" : "monthly";
    const value = isPro ? (isAnnual ? 80 : 12.9) : (isAnnual ? 50 : 8.9);
    trackBeginCheckout(plan, cycle, value);

    setLoadingCheckout(priceId);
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
        throw new Error(msg || "Impossible de démarrer la session de paiement.");
      }
      if (!data?.url) {
        throw new Error("Impossible de démarrer la session de paiement.");
      }
      window.location.href = data.url;
    } catch (err: any) {
      toast(err.message || "Erreur lors de la redirection vers la caisse Stripe.", "danger");
      setLoadingCheckout(null);
    }
  };

  const handleConnectOnboarding = async () => {
    setLoadingConnect(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-connect-account");
      if (error || !data?.url) {
        throw new Error(error?.message || "Erreur lors de la création du compte Stripe Connect.");
      }
      window.location.href = data.url;
    } catch (err: any) {
      toast(err.message || "Impossible d'ouvrir l'onboarding Stripe.", "danger");
      setLoadingConnect(false);
    }
  };

  const handleResetStripeConnect = async () => {
    if (!company?.id) return;
    if (!window.confirm("Êtes-vous sûr de vouloir réinitialiser la connexion Stripe Connect ?")) return;
    setLoadingConnect(true);
    try {
      const { error } = await supabase
        .from("companies")
        .update({ stripe_connect_account_id: null })
        .eq("id", company.id);

      if (error) throw error;
      toast("Compte Stripe réinitialisé. Vous pouvez maintenant relancer la configuration.", "success");
      await refreshProfile();
      setConnectStatus({ hasAccount: false, chargesEnabled: false });
    } catch (err: any) {
      toast(err.message || "Erreur lors de la réinitialisation de Stripe Connect", "danger");
    } finally {
      setLoadingConnect(false);
    }
  };

  const handleSaveCompany = async (e: FormEvent) => {
    e.preventDefault();
    if (!company) return;
    setSavingCompany(true);
    try {
      const rawSiret = siret.replace(/\s/g, "");
      const { error } = await supabase
        .from("companies")
        .update({
          siret: rawSiret,
          legal_name: legalName,
          commercial_name: commercialName || null,
          address,
          postal_code: postalCode || null,
          city: city || null,
          structure,
          activity_type: activityType,
          urssaf_frequency: toDbUrssafFrequency(urssafFrequency),
          vat_regime: vatRegime,
          vat_option: vatOption,
          previous_ca: parseFloat(previousCa) || 0,
        })
        .eq("id", company.id);

      if (error) throw error;
      setCompanyUrssafPreference(company.id, urssafFrequency);
      toast("Informations d'entreprise mises à jour avec succès !", "success");
      await refreshProfile();
    } catch (err: any) {
      toast(err.message || "Erreur lors de la sauvegarde.", "danger");
    } finally {
      setSavingCompany(false);
    }
  };

  const handleSaveBankDetails = async (e: FormEvent) => {
    e.preventDefault();
    if (!company) return;
    setSavingBank(true);
    try {
      const { error } = await supabase
        .from("companies")
        .update({
          iban: normalizeIban(iban),
          bic: normalizeBic(bic),
          bank_account_holder: bankAccountHolder.trim() || null,
        })
        .eq("id", company.id);
      if (error) throw error;
      toast("Coordonnées bancaires enregistrées !", "success");
      await refreshProfile();
    } catch (err: any) {
      toast(err.message || "Erreur lors de l'enregistrement du RIB.", "danger");
    } finally {
      setSavingBank(false);
    }
  };

  const handleLookupSiret = async () => {
    const rawSiret = siret.replace(/\D/g, "");
    if (rawSiret.length !== 9 && rawSiret.length !== 14) {
      toast("Veuillez saisir un SIREN (9 chiffres) ou un SIRET (14 chiffres).", "danger");
      return;
    }
    setSearchingSiret(true);
    try {
      const resultData = await lookupCompanyBySiretOrSiren(rawSiret, async (siret14) => {
        const { data, error } = await supabase.functions.invoke("siret-lookup", {
          body: { siret: siret14 },
        });
        if (error || !data) return null;
        return data;
      });

      if (!resultData) {
        throw new Error("SIRET introuvable dans le registre officiel.");
      }

      if (resultData.legal_name === "[NON-DIFFUSIBLE]") {
        toast("Votre statut est enregistré comme 'Non diffusable' auprès de l'INSEE. Veuillez saisir vos coordonnées manuellement.", "info");
      } else {
        if (resultData.siret && resultData.siret.length === 14) {
          setSiret(formatSiret(resultData.siret));
        }
        if (resultData.legal_name) setLegalName(resultData.legal_name);
        if (resultData.address && resultData.address !== "[NON-DIFFUSIBLE]") {
          setAddress(resultData.address);
        }
        if (resultData.postal_code) setPostalCode(resultData.postal_code);
        if (resultData.city) setCity(resultData.city);
        if (resultData.categorie_juridique) {
          const deduced = deduceStructureFromJuridique(resultData.categorie_juridique);
          setStructure(deduced);
          if (isSocietyStructure(deduced)) {
            setUrssafFrequency("not_concerned");
          }
        }
        toast("Informations de l'entreprise récupérées depuis l'INSEE !", "success");
      }
    } catch (err: any) {
      toast(err.message || "Erreur lors de la recherche SIRET", "danger");
    } finally {
      setSearchingSiret(false);
    }
  };

  const handleLogoUpload = async (file: File) => {
    if (!company) return;
    setLogoUploading(true);
    setLogoError(null);
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("Le fichier ne doit pas dépasser 2 Mo.");
      const ext = file.name.split(".").pop() || "png";
      const path = `${company.id}/logo.${ext}`;
      
      let uploadRes = await supabase.storage.from("company-assets").upload(path, file, { upsert: true, contentType: file.type });
      let bucket = "company-assets";
      if (uploadRes.error) {
        const fallbackRes = await supabase.storage.from("logos").upload(path, file, { upsert: true, contentType: file.type });
        if (fallbackRes.error) throw uploadRes.error;
        bucket = "logos";
      }

      const { data: publicUrlData } = supabase.storage.from(bucket).getPublicUrl(path);
      const newLogoUrl = `${publicUrlData.publicUrl}?v=${Date.now()}`;
      setLogoUrl(newLogoUrl);
      await supabase.from("companies").update({ logo_url: newLogoUrl }).eq("id", company.id);
      toast("Logo mis à jour avec succès !", "success");
      await refreshProfile();
    } catch (err: any) {
      setLogoError(err.message);
      toast(err.message || "Erreur lors du transfert du logo", "danger");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleRemoveLogo = async () => {
    setLogoUrl("");
    if (company?.id) {
      try {
        await supabase.from("companies").update({ logo_url: null }).eq("id", company.id);
        toast("Logo retiré avec succès !", "success");
        await refreshProfile();
      } catch (err: any) {
        toast(err.message || "Erreur lors du retrait du logo", "danger");
      }
    }
  };

  const handleSaveDesign = async (e: FormEvent) => {
    e.preventDefault();
    if (!company) return;
    setSavingDesign(true);
    try {
      const { error } = await supabase
        .from("companies")
        .update({
          logo_url: logoUrl || null,
          accent_color: accentColor,
          invoice_footer: invoiceFooter || null,
        })
        .eq("id", company.id);

      if (error) throw error;
      toast("Personnalisation visuelle mise à jour avec succès !", "success");
      await refreshProfile();
    } catch (err: any) {
      toast(err.message || "Erreur lors de la sauvegarde du style.", "danger");
    } finally {
      setSavingDesign(false);
    }
  };

  const currentPlan = profile?.plan || "starter";
  const isTrialEligible = !profile?.trial_used && !profile?.stripe_subscription_id;

  const isMatthias =
    user?.email?.toLowerCase() === "matthiasollivier123@gmail.com" ||
    profile?.email?.toLowerCase() === "matthiasollivier123@gmail.com";

  return (
    <PageContainer title="Paramètres" subtitle="Gérez votre abonnement, votre entreprise et vos intégrations en toute simplicité">
      <div className="space-y-6 max-w-6xl">
        
        {/* Navigation Tabs Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-border no-scrollbar">
          {[
            { id: "company", label: "Entreprise et SIRET", icon: Building },
            { id: "plans", label: "Mon plan et facturation", icon: CreditCard },
            { id: "connect", label: "Encaissement Stripe", icon: Zap },
            { id: "bank", label: "Banque et synchro", icon: Landmark },
            { id: "compliance", label: "Réception et conformité", icon: ShieldCheck },
            { id: "ai", label: "Assistant IA et WhatsApp", icon: Bot },
          ]
            .filter((t) => t.id !== "bank" || isMatthias)
            .map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-pill text-xs font-bold whitespace-nowrap transition-all ${
                    activeTab === t.id
                      ? "bg-primary text-white shadow-sm"
                      : "bg-surface text-muted hover:text-text hover:bg-surface-hover border border-border/60"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
        </div>

        {/* TAB 1: MON ENTREPRISE */}
        {activeTab === "company" && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="flex items-center space-x-3 border-b border-border pb-3">
              <Building className="w-6 h-6 text-brand-primary" />
              <h2 className="text-xl font-bold text-text">Informations de l'entreprise</h2>
            </div>

            <Card className="p-6">
              <form onSubmit={handleSaveCompany} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="flex gap-2 items-end">
                    <div className="flex-1">
                      <Input
                        label="Numéro SIRET (14 chiffres)"
                        placeholder="123 456 789 00012"
                        value={siret}
                        onChange={(e) => setSiret(formatSiret(e.target.value))}
                        helperText="Recherchez vos infos officielles via l'API INSEE."
                        required
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleLookupSiret}
                      disabled={searchingSiret || siret.replace(/\s/g, "").length !== 14}
                      className="h-10 text-xs px-3"
                    >
                      {searchingSiret ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
                      Rechercher
                    </Button>
                  </div>

                  <Input
                    label="Dénomination sociale (Nom légal)"
                    placeholder="ex: Jean Dupont SAS"
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    required
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="Nom commercial (optionnel)"
                    placeholder="ex: Bylz Studio"
                    value={commercialName}
                    onChange={(e) => setCommercialName(e.target.value)}
                  />

                  <Input
                    label="Adresse (rue et numéro)"
                    placeholder="12 rue de la Paix"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    required
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="Code postal"
                    placeholder="75002"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    required
                  />
                  <Input
                    label="Ville"
                    placeholder="Paris"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    required
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Select
                    label="Forme juridique"
                    value={structure}
                    onChange={(e) => {
                      const next = e.target.value as CompanyStructure;
                      setStructure(next);
                      if (isSocietyStructure(next)) {
                        setUrssafFrequency("not_concerned");
                      } else if (urssafFrequency === "not_concerned") {
                        setUrssafFrequency("monthly");
                      }
                    }}
                  >
                    <option value="micro">Micro-entreprise (Auto-entrepreneur)</option>
                    <option value="sasu">SASU (SAS Unipersonnelle)</option>
                    <option value="sas">SAS / SA (Société par Actions)</option>
                    <option value="eurl">EURL (SARL Unipersonnelle)</option>
                    <option value="sarl">SARL (Société à Responsabilité Limitée)</option>
                  </Select>

                  <Select label="Nature de l'activité" value={activityType} onChange={(e) => setActivityType(e.target.value as any)}>
                    <option value="freelance_bnc">Profession libérale / Freelance (BNC)</option>
                    <option value="artisan_bic">Artisan / Prestation de services (BIC)</option>
                    <option value="commerce">Achat / Vente de marchandises (BIC)</option>
                    <option value="liberal">Autre profession libérale réglementée</option>
                  </Select>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Select
                    label="Déclaration URSSAF"
                    value={urssafFrequency}
                    onChange={(e) => setUrssafFrequency(e.target.value as UrssafFrequencyOption)}
                  >
                    <option value="not_concerned">Non concerné (société)</option>
                    <option value="monthly">Mensuelle</option>
                    <option value="quarterly">Trimestrielle</option>
                  </Select>

                  <Select label="Régime de TVA" value={vatRegime} onChange={(e) => setVatRegime(e.target.value as any)}>
                    <option value="franchise">Franchise en base (TVA non applicable)</option>
                    <option value="vat">Réel simplifié / normal (TVA applicable)</option>
                  </Select>

                  {vatRegime === "vat" && (
                    <Select
                      label="Option de paiement de la TVA"
                      value={vatOption}
                      onChange={(e) => setVatOption(e.target.value as any)}
                    >
                      <option value="non_renseigne">Non renseigné (aucune mention sur les factures)</option>
                      <option value="encaissements">Encaissements (prestation de services par défaut)</option>
                      <option value="debits">Option d'après les débits (mention légale obligatoire)</option>
                    </Select>
                  )}
                </div>

                <div className="flex justify-end pt-2">
                  <Button type="submit" variant="primary" disabled={savingCompany}>
                    {savingCompany ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                    Sauvegarder les informations
                  </Button>
                </div>
              </form>
            </Card>

            <Card id="bank-rib" className="p-6 space-y-4">
              <div>
                <h3 className="text-base font-bold text-text flex items-center gap-2">
                  <Landmark className="w-5 h-5 text-brand-primary" />
                  <span>Coordonnées bancaires (RIB)</span>
                </h3>
                <p className="text-xs text-muted mt-1">
                  Ces informations s'affichent automatiquement en bas de vos factures si elles sont renseignées.
                </p>
              </div>
              <form onSubmit={handleSaveBankDetails} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <Input
                    label="Titulaire du compte"
                    placeholder="ex : SARL MON AUTO"
                    value={bankAccountHolder}
                    onChange={(e) => setBankAccountHolder(e.target.value)}
                  />
                  <Input
                    label="IBAN"
                    placeholder="FR76 3000 4010 7300 0102 7802 264"
                    value={iban}
                    onChange={(e) => setIban(formatIban(e.target.value))}
                  />
                  <Input
                    label="BIC"
                    placeholder="BNPAFRPPXXX"
                    value={bic}
                    onChange={(e) => setBic(e.target.value.replace(/\s+/g, "").toUpperCase())}
                    maxLength={11}
                  />
                </div>
                <div className="flex justify-end">
                  <Button type="submit" variant="primary" disabled={savingBank}>
                    {savingBank ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                    Sauvegarder le RIB
                  </Button>
                </div>
              </form>
            </Card>

            <Card className="p-6 space-y-6">
              <div>
                <h3 className="text-base font-bold text-text flex items-center gap-2">
                  <Palette className="w-5 h-5 text-brand-primary" />
                  <span>Personnalisation visuelle des devis & factures</span>
                </h3>
                <p className="text-xs text-muted mt-1">
                  Adaptez l'apparence de vos documents légaux à l'identité visuelle de votre entreprise.
                </p>
              </div>

              {/* Starter Included Callout Banner */}
              <div className="flex items-start sm:items-center gap-2.5 p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/50 text-xs text-blue-900 dark:text-blue-200 font-medium">
                <Sparkles className="w-4 h-4 flex-shrink-0 mt-0.5 sm:mt-0 text-blue-600 dark:text-blue-400" />
                <span>
                  <strong>Inclus dans tous les plans (Starter, Solo et Pro) :</strong> Votre logo et votre couleur d'accentuation sont appliqués automatiquement sur tous vos devis, factures et fichiers PDF avec mentions légales.
                </span>
              </div>

              <form onSubmit={handleSaveDesign} className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Left Column: Form Controls */}
                  <div className="lg:col-span-7 space-y-5">
                    {/* Logo Section */}
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-muted uppercase tracking-wider">
                        Logo de l'entreprise
                      </label>
                      <div className="flex items-center gap-4">
                        {logoUrl ? (
                          <div className="relative group w-16 h-16 rounded-xl border border-border overflow-hidden bg-white p-1 flex items-center justify-center shadow-sm flex-shrink-0">
                            <img src={logoUrl} alt="Logo entreprise" className="w-full h-full object-contain" />
                          </div>
                        ) : (
                          <div className="w-16 h-16 rounded-xl bg-surface-hover border border-dashed border-border flex items-center justify-center text-muted flex-shrink-0">
                            <Building className="w-7 h-7 opacity-40" />
                          </div>
                        )}
                        <div className="space-y-1.5 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <input
                              type="file"
                              id="logo-upload"
                              accept="image/png, image/jpeg, image/webp, image/svg+xml"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void handleLogoUpload(f);
                              }}
                              className="hidden"
                            />
                            <label
                              htmlFor="logo-upload"
                              className="inline-flex items-center justify-center h-9 px-4 rounded-xl border border-border bg-surface hover:bg-surface-hover text-xs font-bold text-text cursor-pointer transition-colors shadow-sm"
                            >
                              {logoUploading ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                              ) : (
                                <Upload className="w-3.5 h-3.5 mr-1.5" />
                              )}
                              {logoUrl ? "Changer le logo" : "Télécharger un logo"}
                            </label>

                            {logoUrl && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={handleRemoveLogo}
                                className="text-danger hover:bg-danger/10 text-xs font-semibold h-9 px-3"
                              >
                                <Trash2 className="w-3.5 h-3.5 mr-1" />
                                Retirer
                              </Button>
                            )}
                          </div>
                          <p className="text-[11px] text-muted">
                            PNG, JPG, WEBP ou SVG (max. 2 Mo). Privilégiez un fond transparent.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Accent Color Section */}
                    <div className="space-y-2 pt-2 border-t border-border/60">
                      <label className="block text-xs font-bold text-muted uppercase tracking-wider">
                        Couleur d'accentuation des documents
                      </label>
                      <div className="space-y-3">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          {ACCENT_COLORS.map((col) => (
                            <button
                              key={col}
                              type="button"
                              onClick={() => setAccentColor(col)}
                              className={`w-8 h-8 rounded-full transition-transform flex items-center justify-center border-2 ${
                                accentColor.toLowerCase() === col.toLowerCase()
                                  ? "scale-110 border-white shadow-md ring-2 ring-primary"
                                  : "border-transparent hover:scale-105"
                              }`}
                              style={{ backgroundColor: col }}
                              title={col}
                            >
                              {accentColor.toLowerCase() === col.toLowerCase() && (
                                <Check className="w-4 h-4 text-white drop-shadow-md" />
                              )}
                            </button>
                          ))}
                        </div>

                        {/* Custom Hex Picker */}
                        <div className="flex items-center gap-2 max-w-xs">
                          <input
                            type="color"
                            value={accentColor}
                            onChange={(e) => setAccentColor(e.target.value)}
                            className="w-8 h-8 rounded-lg border border-border cursor-pointer bg-transparent p-0.5"
                            title="Choisir une couleur personnalisée"
                          />
                          <Input
                            type="text"
                            value={accentColor.toUpperCase()}
                            onChange={(e) => setAccentColor(e.target.value)}
                            placeholder="#2563EB"
                            className="text-xs font-mono h-8"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Invoice Footer Mentions */}
                    <div className="space-y-1.5 pt-2 border-t border-border/60">
                      <label className="block text-xs font-bold text-muted uppercase tracking-wider">
                        Mentions de bas de page (Pied de facture)
                      </label>
                      <textarea
                        rows={3}
                        value={invoiceFooter}
                        onChange={(e) => setInvoiceFooter(e.target.value)}
                        placeholder="Ex: IBAN : FR76 ... • Règlement par virement sous 30 jours • Assurance décennale X n°12345..."
                        className="w-full bg-surface border border-border rounded-xl p-3 text-xs text-text placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                      <p className="text-[11px] text-muted">
                        Ces mentions sont insérées en bas de page de toutes vos factures et devis officiels.
                      </p>
                    </div>
                  </div>

                  {/* Right Column: Live Mini-Preview */}
                  <div className="lg:col-span-5 space-y-2">
                    <label className="block text-xs font-bold text-muted uppercase tracking-wider">
                      Aperçu en direct
                    </label>
                    <div className="bg-white rounded-2xl p-5 border border-border shadow-lg space-y-4 text-slate-900 select-none">
                      {/* Preview Header */}
                      <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                        <div className="flex items-center gap-2.5">
                          {logoUrl ? (
                            <img
                              src={logoUrl}
                              alt="Logo preview"
                              className="w-14 h-14 object-contain rounded-lg border border-slate-200 bg-white p-0.5"
                            />
                          ) : (
                            <div
                              className="w-14 h-14 rounded-lg flex items-center justify-center text-white text-sm font-bold"
                              style={{ backgroundColor: accentColor }}
                            >
                              {(commercialName || legalName || "B").slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate max-w-[140px]">
                              {commercialName || legalName || "Votre Entreprise"}
                            </p>
                            <p className="text-[10px] text-slate-500 truncate max-w-[140px]">
                              {address || "Paris, France"}
                            </p>
                          </div>
                        </div>

                        <span
                          className="px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider text-white shadow-sm"
                          style={{ backgroundColor: accentColor }}
                        >
                          FACTURE
                        </span>
                      </div>

                      {/* Preview Line Items Mock */}
                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex justify-between text-slate-500 text-[10px] pb-1 border-b border-slate-100">
                          <span>Description</span>
                          <span>Total HT</span>
                        </div>
                        <div className="flex justify-between py-1 text-slate-700 font-medium">
                          <span>Prestation de services</span>
                          <span>1 000,00 €</span>
                        </div>
                      </div>

                      {/* Preview Total */}
                      <div className="pt-2 border-t border-slate-200 flex justify-between items-center">
                        <span className="text-xs font-bold text-slate-900">Net à payer</span>
                        <span className="text-sm font-black" style={{ color: accentColor }}>
                          1 000,00 €
                        </span>
                      </div>

                      {/* Preview Footer */}
                      {invoiceFooter && (
                        <div className="pt-2 border-t border-slate-100 text-[9px] text-slate-700 line-clamp-2 leading-tight">
                          {invoiceFooter}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-3 border-t border-border">
                  <Button type="submit" variant="primary" disabled={savingDesign} className="bylz-glow-cta px-6">
                    {savingDesign ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                    Sauvegarder le style
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* TAB 2: MON PLAN & FACTURATION */}
        {activeTab === "plans" && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="flex items-center space-x-3 border-b border-border pb-3">
              <CreditCard className="w-6 h-6 text-brand-primary" />
              <h2 className="text-xl font-bold text-text">Abonnement & Facturation</h2>
            </div>

            <Card className="p-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center space-x-3">
                    <span className="text-sm text-muted font-medium">Votre plan actuel :</span>
                    <Badge variant={currentPlan === "starter" ? "default" : "warning"}>
                      {PLAN_LABELS[currentPlan] || currentPlan.toUpperCase()}
                    </Badge>
                  </div>
                  <div className="text-2xl font-extrabold text-text pt-1">
                    {currentPlan === "starter" ? "Gratuit" : `${PLAN_PRICES[currentPlan as keyof typeof PLAN_PRICES]?.annual || 50} € / an`}
                  </div>
                </div>

                {profile?.stripe_customer_id && (
                  <Button variant="outline" onClick={handleOpenPortal} disabled={loadingPortal} className="flex items-center space-x-2">
                    {loadingPortal ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <ExternalLink className="w-4 h-4 mr-2" />}
                    <span>Gérer mon abonnement (Portail Stripe)</span>
                  </Button>
                )}
              </div>
            </Card>

            <div className="flex justify-center pt-2">
              <BillingToggle billingCycle={billingCycle} onChange={setBillingCycle} />
            </div>

            {/* Plans Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Starter Plan */}
              <Card className={cn("p-6 flex flex-col justify-between", currentPlan === "starter" ? "border-primary bg-primary/5" : "border-border")}>
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold text-text">Starter</h3>
                    {currentPlan === "starter" && <Badge variant="primary">Plan actuel</Badge>}
                  </div>
                  <div>
                    <div className="text-3xl font-extrabold tabular-nums text-text">
                      0 € <span className="text-xs font-normal text-muted">/ mois</span>
                    </div>
                    <p className="text-xs text-muted mt-1">Gratuit sans engagement</p>
                  </div>
                  <ul className="space-y-2 text-xs text-muted">
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-success" /> Devis, factures, avoirs & clients illimités</li>
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-success" /> Estimation URSSAF, jauge TVA & livre des recettes CSV</li>
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-success" /> Relance manuelle en 1 clic & 10 demandes IA web/mois</li>
                  </ul>
                </div>
                {currentPlan === "starter" ? (
                  <div className="mt-6 py-2.5 text-center text-xs font-bold text-muted bg-surface-hover rounded-xl border border-border">
                    Plan actuel
                  </div>
                ) : (
                  <div className="mt-6 py-2.5 text-center text-xs text-muted">
                    Formule gratuite
                  </div>
                )}
              </Card>

              {/* Solo Plan */}
              <Card className={cn("p-6 flex flex-col justify-between", currentPlan === "solo" ? "border-primary bg-primary/5" : "border-primary/30")}>
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold text-text">Solo</h3>
                    {currentPlan === "solo" ? (
                      <Badge variant="primary">Plan actuel</Badge>
                    ) : currentPlan === "starter" ? (
                      <Badge variant="default">Recommandé</Badge>
                    ) : null}
                  </div>
                  <div>
                    <div className="text-3xl font-extrabold tabular-nums text-text">
                      {billingCycle === "annual"
                        ? `${PLANS_DATA.solo.pricing.annualTotal} €`
                        : `${PLANS_DATA.solo.pricing.monthlyPrice.toFixed(2).replace(".", ",")} €`}{" "}
                      <span className="text-xs font-normal text-muted">/ {billingCycle === "annual" ? "an" : "mois"}</span>
                    </div>
                    {billingCycle === "annual" ? (
                      <p className="text-xs font-bold text-success mt-1">
                        (soit {PLANS_DATA.solo.pricing.annualMonthlyEquivFormatted} / mois • {PLANS_DATA.solo.pricing.annualSavingsFormatted} d'économie)
                      </p>
                    ) : (
                      <p className="text-xs text-muted mt-1">Facturé 8,90 € / mois sans engagement</p>
                    )}
                  </div>
                  <ul className="space-y-2 text-xs text-muted">
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-primary" /> Tout le plan Starter inclus</li>
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-primary" /> Relances automatiques J+7 / J+14 / J+30</li>
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-primary" /> Import d'anciennes factures PDF</li>
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-primary" /> Assistant IA web : 50 demandes / mois</li>
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-primary" /> Réponse par e-mail sous 24 h ouvrées</li>
                  </ul>
                </div>
                {currentPlan === "solo" ? (
                  <div className="mt-6 py-2.5 text-center text-xs font-bold text-primary bg-primary/10 rounded-xl border border-primary/20">
                    Plan actuel
                  </div>
                ) : (
                  <div className="mt-6 space-y-2">
                    <Button onClick={() => void handleCheckout(billingCycle === "annual" ? STRIPE_PRICE_SOLO_ANNUAL : STRIPE_PRICE_SOLO_MONTHLY)} className="w-full">
                      Choisir Solo
                    </Button>
                    <p className="text-[11px] text-muted text-center leading-tight">
                      {isTrialEligible
                        ? "14 jours d'essai gratuit (0 € prélevé aujourd'hui) • Sans engagement • Résiliable à tout moment depuis vos paramètres"
                        : "Paiement immédiat via Stripe, résiliable à tout moment depuis vos paramètres"}
                    </p>
                  </div>
                )}
              </Card>

              {/* Pro Plan */}
              <Card className={cn("p-6 flex flex-col justify-between", currentPlan === "pro" ? "border-accent bg-accent/10" : "border-accent bg-accent/5")}>
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold text-text">Pro</h3>
                    {currentPlan === "pro" ? (
                      <Badge variant="primary">Plan actuel</Badge>
                    ) : (
                      <Badge variant="warning">Multi-entreprises</Badge>
                    )}
                  </div>
                  <div>
                    <div className="text-3xl font-extrabold tabular-nums text-text">
                      {billingCycle === "annual"
                        ? `${PLANS_DATA.pro.pricing.annualTotal} €`
                        : `${PLANS_DATA.pro.pricing.monthlyPrice.toFixed(2).replace(".", ",")} €`}{" "}
                      <span className="text-xs font-normal text-muted">/ {billingCycle === "annual" ? "an" : "mois"}</span>
                    </div>
                    {billingCycle === "annual" ? (
                      <p className="text-xs font-bold text-success mt-1">
                        (soit {PLANS_DATA.pro.pricing.annualMonthlyEquivFormatted} / mois • {PLANS_DATA.pro.pricing.annualSavingsFormatted} d'économie)
                      </p>
                    ) : (
                      <p className="text-xs text-muted mt-1">Facturé 12,90 € / mois sans engagement</p>
                    )}
                  </div>
                  <ul className="space-y-2 text-xs text-muted">
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-accent" /> Tout le plan Solo inclus</li>
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-accent" /> Assistant IA web illimité</li>
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-accent" /> Assistant sur WhatsApp (texte et vocal)</li>
                    <li className="flex items-center gap-2"><Check className="w-4 h-4 text-accent" /> Paiement en ligne par carte (Stripe Connect)</li>
                  </ul>
                </div>
                {currentPlan === "pro" ? (
                  <div className="mt-6 py-2.5 text-center text-xs font-bold text-accent bg-accent/15 rounded-xl border border-accent/30">
                    Plan actuel
                  </div>
                ) : (
                  <div className="mt-6 space-y-2">
                    <Button onClick={() => void handleCheckout(billingCycle === "annual" ? STRIPE_PRICE_PRO_ANNUAL : STRIPE_PRICE_PRO_MONTHLY)} className="w-full bylz-glow-cta">
                      Choisir Pro
                    </Button>
                    <p className="text-[11px] text-muted text-center leading-tight">
                      {isTrialEligible
                        ? "14 jours d'essai gratuit (0 € prélevé aujourd'hui) • Sans engagement • Résiliable à tout moment depuis vos paramètres"
                        : "Paiement immédiat via Stripe, résiliable à tout moment depuis vos paramètres"}
                    </p>
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* TAB 3: STRIPE CONNECT */}
        {activeTab === "connect" && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="flex items-center space-x-3 border-b border-border pb-3">
              <ShieldCheck className="w-6 h-6 text-brand-primary" />
              <h2 className="text-xl font-bold text-text">Encaissements Stripe Connect</h2>
            </div>
            <Card className="p-6">
              <div className="space-y-4">
                <h3 className="text-lg font-bold text-text">Paiement par carte bancaire direct sur factures</h3>
                <p className="text-xs text-muted">Permettez à vos clients de régler leurs factures en 1 clic par carte bancaire. Réservé à l'offre Pro (80 €/an).</p>
                {!canUseFeature(profile?.plan, "paymentLinks") ? (
                  <Button type="button" onClick={() => setUpgradeModalOpen(true)}>
                    Débloquer avec le Plan Pro
                  </Button>
                ) : connectStatus?.chargesEnabled ? (
                  <Badge variant="success">Stripe Connect Actif ✓</Badge>
                ) : (
                  <Button onClick={handleConnectOnboarding} disabled={loadingConnect}>
                    {loadingConnect ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                    Activer les paiements en ligne
                  </Button>
                )}
              </div>
            </Card>
          </div>
        )}

        {/* TAB 4: BANQUE */}
        {activeTab === "bank" && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <FeatureLockWrapper feature="paymentLinks" title="Rapprochement Bancaire" description="Connectez vos comptes bancaires professionnels et rapprochez vos factures automatiquement.">
              <BankSyncSection />
            </FeatureLockWrapper>
          </div>
        )}

        {/* TAB 5: RÉCEPTION ÉLECTRONIQUE, CONFORMITÉ & RELANCES */}
        {activeTab === "compliance" && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <FactPulseReceptionSection />
            <ComplianceSection />

            {/* C11: Une seule page de réglage pour les relances */}
            <Card className="p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Clock className="w-5 h-5 text-primary" />
                    <h3 className="text-base font-bold text-text">Relances automatiques des impayés</h3>
                  </div>
                  <p className="text-xs text-muted max-w-xl">
                    Configurez vos règles de relance automatique (J+7, J+14, J+30), personnalisez vos messages et consultez l'historique complet des envois sur la page dédiée.
                  </p>
                </div>
                <Link to="/reminders">
                  <Button variant="outline" size="sm" className="whitespace-nowrap font-bold">
                    Accéder aux réglages de relances →
                  </Button>
                </Link>
              </div>
            </Card>

            <PushNotificationToggle />
          </div>
        )}

        {/* TAB 6: IA & WHATSAPP */}
        {activeTab === "ai" && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <FeatureLockWrapper
              feature="paymentLinks"
              title="Assistant IA sur WhatsApp (texte et vocal)"
              description="Connectez votre numéro WhatsApp pour créer vos brouillons de devis et factures par message texte ou note vocale (offre Pro)."
            >
              <WhatsAppCopilotSection />
            </FeatureLockWrapper>
            <Card className="p-6">
              <h3 className="text-base font-bold text-text mb-2 flex items-center gap-2">
                <Bot className="w-4 h-4 text-primary-text" />
                <span>Assistant IA dans l'application web</span>
              </h3>
              <p className="text-xs text-muted mb-4">
                Posez vos questions et préparez vos brouillons depuis l'espace Assistant (10 demandes/mois en Starter, 50/mois en Solo, illimité en Pro).
              </p>
              <Link to="/assistant">
                <Button variant="outline" size="sm">Ouvrir l'espace Assistant IA →</Button>
              </Link>
            </Card>
          </div>
        )}

        <UpgradeModal
          open={upgradeModalOpen}
          onClose={() => setUpgradeModalOpen(false)}
          feature="paymentLinks"
          targetPlan="pro"
        />

      </div>
    </PageContainer>
  );
}
