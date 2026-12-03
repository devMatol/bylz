import { useState, useEffect, useMemo } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import {
  ShieldCheck,
  CheckCircle2,
  ChevronDown,
  FileText,
  Check,
  ArrowRight,
  Users,
  BookOpen,
  LayoutDashboard,
  Calculator,
  BellRing,
  Bot,
  Layers,
  Sparkles,
  Wallet,
  Compass,
} from "lucide-react";
import { SEO } from "../components/seo/SEO";
import { SEO_METADATA } from "../lib/seoMeta";
import { PLANS_DATA, VAT_MENTION_FRANCHISE } from "../lib/plansData";
import { isWhatsAppStarterEnabled } from "../lib/planLimits";
import { HOME_FAQS } from "../data/faqData";
import { MarketingNavbar } from "../components/marketing/MarketingNavbar";
import { MarketingFooter } from "../components/marketing/MarketingFooter";
import { BillingToggle } from "../components/shared/BillingToggle";
import { type BillingCycle } from "../lib/constants";
import { useAuth } from "../contexts/AuthContext";
import { trackScrollDepth, trackCtaClick } from "../lib/analytics";

const MODULES_OVERVIEW = [
  {
    num: "1",
    id: "devis-factures",
    title: "Devis et factures",
    desc: "Créez vos devis, transformez-les en factures ou avoirs en 1 clic et téléchargez vos PDF.",
    icon: FileText,
  },
  {
    num: "2",
    id: "clients",
    title: "Clients",
    desc: "Enregistrez vos clients particuliers et entreprises avec recherche automatique par SIRET.",
    icon: Users,
  },
  {
    num: "3",
    id: "catalogue",
    title: "Catalogue",
    desc: "Sauvegardez vos prestations et produits avec leurs tarifs HT pour facturer plus vite.",
    icon: BookOpen,
  },
  {
    num: "4",
    id: "suivi",
    title: "Suivi commercial",
    desc: "Suivez l'état de chaque devis et facture (brouillon, en attente, en retard, payée).",
    icon: LayoutDashboard,
  },
  {
    num: "5",
    id: "declarations",
    title: "Déclarations et TVA",
    desc: "Consultez l'estimation de vos cotisations URSSAF, la jauge TVA et votre livre des recettes.",
    icon: Calculator,
  },
  {
    num: "6",
    id: "relances",
    title: "Relances d'impayés",
    desc: "Envoyez des rappels manuels ou activez des relances automatiques par e-mail selon vos délais.",
    icon: BellRing,
  },
  {
    num: "7",
    id: "assistant-ia",
    title: "Assistant IA",
    desc: "Préparez vos brouillons et consultez votre chiffre d'affaires depuis l'app web ou WhatsApp.",
    icon: Bot,
  },
] as const;

const WHY_BYLZ_REASONS = [
  {
    icon: Layers,
    title: "Tout l'outil au même endroit",
    desc: "Devis, factures, clients, catalogue, suivi, relances, livre des recettes et estimation URSSAF réunis dans un seul espace.",
  },
  {
    icon: Compass,
    title: "Pensé pour ceux qui débutent",
    desc: "Mentions légales essentielles pré-remplies, guide sans jargon et jauge claire pour anticiper le seuil de TVA dès la première facture.",
  },
  {
    icon: Sparkles,
    title: "Un assistant IA au quotidien",
    desc: "Dans l'application web et par WhatsApp (texte ou note vocale), créez des brouillons et suivez votre activité sans ouvrir un tableur (offre Pro).",
  },
  {
    icon: Wallet,
    title: "Des prix affichés sans TVA en plus",
    desc: `Starter gratuit à 0 € (3 factures par mois et 3 clients actifs), Solo à ${PLANS_DATA.solo.pricing.annualTotal} €/an (ou 8,90 €/mois) et Pro à ${PLANS_DATA.pro.pricing.annualTotal} €/an (ou 12,90 €/mois). ${VAT_MENTION_FRANCHISE}.`,
  },
] as const;

export function LandingPage() {
  const { user, profile, loading } = useAuth();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const forcePublic = searchParams.get("public") === "true";

  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("annual");

  useEffect(() => {
    const fired = { 25: false, 50: false, 75: false, 100: false };

    const handleScroll = () => {
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (docHeight <= 0) return;
      const scrollPercent = (window.scrollY / docHeight) * 100;

      if (!fired[25] && scrollPercent >= 25) {
        fired[25] = true;
        trackScrollDepth(25);
      }
      if (!fired[50] && scrollPercent >= 50) {
        fired[50] = true;
        trackScrollDepth(50);
      }
      if (!fired[75] && scrollPercent >= 75) {
        fired[75] = true;
        trackScrollDepth(75);
      }
      if (!fired[100] && scrollPercent >= 99) {
        fired[100] = true;
        trackScrollDepth(100);
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const homeJsonLd = useMemo(
    () => [
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: "Bylz",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        description: SEO_METADATA["/"].description,
        offers: [
          {
            "@type": "Offer",
            price: PLANS_DATA.starter.pricing.monthlyPrice.toFixed(2),
            priceCurrency: "EUR",
            name: "Starter",
            availability: "https://schema.org/InStock",
            url: "https://bylz.fr/tarifs",
          },
          {
            "@type": "Offer",
            price: PLANS_DATA.solo.pricing.monthlyPrice.toFixed(2),
            priceCurrency: "EUR",
            name: "Solo",
            availability: "https://schema.org/InStock",
            url: "https://bylz.fr/tarifs",
          },
          {
            "@type": "Offer",
            price: PLANS_DATA.pro.pricing.monthlyPrice.toFixed(2),
            priceCurrency: "EUR",
            name: "Pro",
            availability: "https://schema.org/InStock",
            url: "https://bylz.fr/tarifs",
          },
        ],
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "Bylz",
        url: "https://bylz.fr",
        logo: "https://bylz.fr/og-image.png",
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: HOME_FAQS.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.a,
          },
        })),
      },
    ],
    []
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (user && !forcePublic) {
    const isStarter = !profile?.plan || profile.plan === "starter";
    const defaultPath = isStarter ? "/invoices" : "/dashboard";
    return <Navigate to={defaultPath} replace />;
  }

  const isTrialEligible = !profile?.trial_used && !profile?.stripe_subscription_id;
  const demoShortcuts = [
    { label: "Éditeur de facture (3 clics)", to: "/essai?tab=invoice" },
    { label: "Devis", to: "/essai?tab=quotes" },
    { label: "Clients & SIRET", to: "/essai?tab=clients" },
    { label: "Catalogue", to: "/essai?tab=catalog" },
    { label: "Tableau de bord URSSAF & TVA", to: "/essai?tab=dashboard" },
  ];

  const primaryModules = MODULES_OVERVIEW.slice(0, 6);
  const assistantModule = MODULES_OVERVIEW[6];
  const AssistantIcon = assistantModule.icon;

  const btnPrimary =
    "inline-flex items-center justify-center font-bold rounded-xl transition-all duration-200 bg-blue-700 hover:bg-blue-800 text-white shadow-sm hover:shadow";

  return (
    <>
      <SEO
        title={SEO_METADATA["/"].title}
        description={SEO_METADATA["/"].description}
        canonical={SEO_METADATA["/"].canonical}
        jsonLd={homeJsonLd}
      />

      <div className="min-h-screen bg-white text-slate-900 selection:bg-blue-100 selection:text-blue-900 font-sans overflow-x-hidden">
        <MarketingNavbar />

        <main id="main-content">
          {/* ========================================================= */}
          {/* 1. HERO                                                   */}
          {/* ========================================================= */}
          <section className="pt-24 pb-8 md:pt-36 md:pb-16 bg-gradient-to-b from-slate-50 via-white to-white border-b border-slate-200 px-4 sm:px-6 lg:px-8">
            <div className="max-w-4xl mx-auto text-center space-y-5 md:space-y-6">
              <h1 className="text-3xl sm:text-5xl lg:text-[3.35rem] font-extrabold tracking-tight text-slate-900 leading-[1.14]">
                Toute votre micro-entreprise au même endroit,{" "}
                <span className="text-blue-700">même si vous venez de vous lancer.</span>
              </h1>

              <p className="text-sm sm:text-lg text-slate-700 leading-relaxed max-w-2xl mx-auto">
                Devis, factures, clients, catalogue, relances, suivi URSSAF et TVA : Bylz suit tout pour vous, avec un assistant IA qui vous aide au quotidien.
              </p>

              <ul className="flex flex-col sm:flex-row sm:flex-wrap items-start sm:items-center justify-center max-w-md sm:max-w-none mx-auto gap-x-5 gap-y-2 pt-1 text-slate-800 text-xs sm:text-sm font-medium text-left">
                <li className="flex items-start sm:items-center gap-1.5">
                  <Check className="w-4 h-4 text-blue-700 stroke-[3] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                  <span>Devis et factures PDF avec mentions obligatoires pré-remplies</span>
                </li>
                <li className="flex items-start sm:items-center gap-1.5">
                  <Check className="w-4 h-4 text-blue-700 stroke-[3] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                  <span>Estimation de vos cotisations URSSAF et jauge TVA</span>
                </li>
                <li className="flex items-start sm:items-center gap-1.5">
                  <Check className="w-4 h-4 text-blue-700 stroke-[3] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                  <span>Relances automatiques et assistant IA (offre Pro)</span>
                </li>
              </ul>

              <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-3">
                <Link to="/signup" onClick={() => trackCtaClick("hero")} className="w-full sm:w-auto">
                  <button className={`${btnPrimary} min-h-[48px] py-3.5 px-8 text-base w-full sm:w-auto`}>
                    Créer mon compte gratuit
                  </button>
                </Link>
                <Link to="/essai" onClick={() => trackCtaClick("hero")} className="w-full sm:w-auto">
                  <button className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl border border-slate-300 bg-white text-slate-800 text-base font-bold hover:bg-slate-50 hover:text-slate-900 transition-colors shadow-sm">
                    Voir Bylz en 30 secondes
                  </button>
                </Link>
              </div>

              <div className="pt-3 flex flex-wrap items-center justify-center gap-y-1.5 gap-x-5 text-xs text-slate-700 font-semibold border-t border-slate-200">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" /> Gratuit jusqu'à 3 factures/mois
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" /> Sans carte bancaire
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" /> Sans engagement
                </span>
              </div>
            </div>
          </section>

          {/* ========================================================= */}
          {/* 2. ACCÈS DIRECT À LA DÉMO INTERACTIVE                     */}
          {/* ========================================================= */}
          <section className="py-6 md:py-12 bg-slate-50 border-b border-slate-200 px-4 sm:px-6 lg:px-8">
            <div className="max-w-5xl mx-auto rounded-2xl bg-white border border-slate-200 p-5 sm:p-7 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
              <div className="space-y-2 max-w-2xl text-left">
                <span className="text-xs font-bold uppercase tracking-wider text-blue-700">
                  Démo sans inscription
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                  Testez la création d'une facture en 3 clics dans la démo
                </h2>
                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                  Ouvrez directement l'environnement d'essai avec un client et deux prestations préchargés pour générer un aperçu PDF, puis parcourez les devis, le catalogue et le tableau de bord.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {demoShortcuts.map((shortcut) => (
                    <Link
                      key={shortcut.to}
                      to={shortcut.to}
                      onClick={() => trackCtaClick("hero")}
                      className="inline-flex items-center min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-800 hover:text-blue-800 border border-slate-200 hover:border-blue-300 text-xs font-semibold transition-colors"
                    >
                      {shortcut.label}
                    </Link>
                  ))}
                </div>
              </div>

              <div className="shrink-0">
                <Link
                  to="/essai"
                  onClick={() => trackCtaClick("hero")}
                  className={`${btnPrimary} min-h-[44px] py-3 px-6 text-sm w-full lg:w-auto gap-2`}
                >
                  <span>Ouvrir la démo interactive</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </section>

          {/* ========================================================= */}
          {/* 3. TOUT CE QUE FAIT BYLZ (7 MODULES EN SCHÉMA SIMPLE)      */}
          {/* ========================================================= */}
          <section id="tout-ce-que-fait-bylz" className="py-8 md:py-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8">
            <div className="max-w-6xl mx-auto space-y-6 md:space-y-10">
              <div className="text-center max-w-3xl mx-auto space-y-2">
                <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
                  Tout ce que fait Bylz
                </h2>
                <p className="text-slate-700 text-xs sm:text-base">
                  Sept modules reliés entre eux pour couvrir votre gestion de micro-entreprise sans tableurs dispersés. Cliquez sur un module pour voir le détail.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5">
                {primaryModules.map((mod) => {
                  const Icon = mod.icon;
                  return (
                    <Link
                      key={mod.id}
                      to={`/fonctionnalites#${mod.id}`}
                      className="group p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 hover:border-blue-500 hover:bg-white transition-all flex flex-col justify-between gap-3 text-left min-h-[44px]"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center shrink-0">
                              <Icon className="w-4 h-4" />
                            </div>
                            <h3 className="font-bold text-sm sm:text-base text-slate-900 group-hover:text-blue-700 transition-colors">
                              {mod.title}
                            </h3>
                          </div>
                          <span className="text-xs font-mono font-bold text-slate-600">
                            0{mod.num}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                          {mod.desc}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 group-hover:underline">
                        <span>Voir le module</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </Link>
                  );
                })}
              </div>

              {/* 7e module en bande transverse pour éviter une carte orpheline */}
              <Link
                to={`/fonctionnalites#${assistantModule.id}`}
                className="group block p-4 sm:p-6 rounded-2xl bg-blue-50/70 border border-blue-200 hover:border-blue-500 hover:bg-blue-50 transition-all text-left"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start sm:items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
                      <AssistantIcon className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono font-bold text-blue-800">07</span>
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 group-hover:text-blue-800">
                          {assistantModule.title}
                        </h3>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-white text-blue-800 border border-blue-200">
                          Web & WhatsApp (Offre Pro)
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-700">
                        {assistantModule.desc}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-blue-800 shrink-0 group-hover:underline">
                    <span>Découvrir l'assistant IA</span>
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </div>
              </Link>
            </div>
          </section>

          {/* ========================================================= */}
          {/* 4. POURQUOI BYLZ (4 RAISONS FACTUELLES)                   */}
          {/* ========================================================= */}
          <section id="pourquoi-bylz" className="py-8 md:py-16 bg-slate-50 border-b border-slate-200 px-4 sm:px-6 lg:px-8">
            <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-4 space-y-3 text-left">
                <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
                  Pourquoi Bylz
                </h2>
                <p className="text-xs sm:text-base text-slate-700 leading-relaxed">
                  Un outil unique pour éviter de multiplier les fichiers entre vos devis, vos factures et vos déclarations.
                </p>
                <div className="pt-1">
                  <Link
                    to="/signup"
                    onClick={() => trackCtaClick("milieu")}
                    className={`${btnPrimary} min-h-[44px] py-2.5 px-5 text-sm`}
                  >
                    Créer mon compte gratuit
                  </Link>
                </div>
              </div>

              <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-5">
                {WHY_BYLZ_REASONS.map((reason) => {
                  const Icon = reason.icon;
                  return (
                    <div
                      key={reason.title}
                      className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 space-y-2 text-left"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-slate-100 text-blue-700 flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <h3 className="font-bold text-sm sm:text-base text-slate-900">
                          {reason.title}
                        </h3>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                        {reason.desc}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* ========================================================= */}
          {/* 5. VOUS VENEZ DE VOUS LANCER ?                            */}
          {/* ========================================================= */}
          <section className="py-8 md:py-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8">
            <div className="max-w-5xl mx-auto space-y-5 md:space-y-8">
              <div className="text-center max-w-3xl mx-auto space-y-1.5 md:space-y-2.5">
                <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                  Vous venez de vous lancer ?
                </h2>
                <p className="text-slate-700 text-xs sm:text-base">
                  Bylz répond simplement aux questions pratiques des premiers mois d'activité, sans jargon.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-5">
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <p className="text-xs sm:text-sm font-bold text-slate-900">
                    Quelles mentions obligatoires sur mes factures ?
                  </p>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    Bylz pré-remplit les mentions essentielles selon votre statut (numérotation suivie, mention EI, franchise de TVA art. 293 B, pénalités de retard).
                  </p>
                </div>

                <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <p className="text-xs sm:text-sm font-bold text-slate-900">
                    Combien mettre de côté pour mes cotisations ?
                  </p>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    Une estimation indicative de vos cotisations URSSAF et de votre net avant impôt est calculée automatiquement à chaque encaissement.
                  </p>
                </div>

                <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <p className="text-xs sm:text-sm font-bold text-slate-900">
                    À quel moment commencer à facturer la TVA ?
                  </p>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    Une jauge suit votre chiffre d'affaires cumulé sur l'année et vous avertit avant d'atteindre le plafond d'exonération.
                  </p>
                </div>

                <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <p className="text-xs sm:text-sm font-bold text-slate-900">
                    Comment relancer un retard sans paraître agressif ?
                  </p>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    Vous suivez les échéances en un coup d'œil et déclenchez des rappels clairs et courtois manuellement ou automatiquement par e-mail.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* ========================================================= */}
          {/* 6. ASSISTANT IA (APP WEB + WHATSAPP, OFFRE PRO)           */}
          {/* ========================================================= */}
          <section className="py-8 md:py-16 bg-slate-900 text-white px-4 sm:px-6 lg:px-8">
            <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-7 md:gap-10 items-center">
              <div className="lg:col-span-7 space-y-4 text-left">
                <span className="inline-block text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Assistant IA Bylz Copilot · Offre Pro
                </span>
                <h2 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight leading-tight">
                  Un assistant IA dans l'application et sur WhatsApp
                </h2>
                <p className="text-slate-200 text-sm sm:text-base leading-relaxed">
                  Disponible avec le Plan Pro ({PLANS_DATA.pro.pricing.annualTotal} €/an ou 12,90 €/mois), Bylz Copilot répond à vos demandes par message texte depuis l'application web ou par texte et note vocale sur WhatsApp.
                </p>
                <ul className="space-y-2 text-xs sm:text-sm text-slate-200">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>Préparer ou modifier un brouillon de devis ou de facture, puis le valider ou l'annuler.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>Consulter votre chiffre d'affaires encaissé et les factures en attente de règlement.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>Obtenir une estimation indicative de vos cotisations URSSAF à partir de vos encaissements.</span>
                  </li>
                </ul>
                <div className="pt-2 flex flex-wrap gap-3">
                  <Link
                    to={user ? "/settings?tab=plans" : "/signup?plan=pro&billing=annual"}
                    onClick={() => trackCtaClick("tarifs")}
                    className="inline-flex items-center justify-center min-h-[44px] px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm transition-colors"
                  >
                    {isTrialEligible ? "Essayer le Plan Pro 14 jours" : "Choisir Pro"}
                  </Link>
                  <Link
                    to="/fonctionnalites#assistant-ia"
                    className="inline-flex items-center justify-center min-h-[44px] px-5 py-3 rounded-xl border border-slate-600 text-slate-100 hover:bg-slate-800 font-semibold text-sm transition-colors"
                  >
                    Détails de l'assistant IA
                  </Link>
                </div>
              </div>

              <div className="lg:col-span-5">
                <div className="rounded-2xl bg-slate-800/80 border border-slate-700 p-4 sm:p-6 space-y-3 text-left">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Exemples d'instructions prises en charge
                  </p>
                  <div className="space-y-2.5 text-xs sm:text-sm">
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-700 text-slate-100">
                      « Crée une facture de 1 200 € pour Acme Studio : création de site vitrine »
                    </div>
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-700 text-slate-100">
                      « Crée un devis de 500 € pour Martin Conseil : audit technique »
                    </div>
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-700 text-slate-100">
                      « Quel est mon chiffre d'affaires encaissé et mon estimation URSSAF ? »
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* ========================================================= */}
          {/* 7. GRILLE TARIFAIRE (Starter, Solo, Pro)                  */}
          {/* ========================================================= */}
          <section id="tarifs" className="py-8 md:py-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8">
            <div className="max-w-6xl mx-auto space-y-5 md:space-y-10">
              <div className="text-center max-w-3xl mx-auto space-y-2 md:space-y-3">
                <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
                  Des tarifs simples, sans TVA en plus
                </h2>
                <p className="text-slate-700 text-xs sm:text-base">
                  Démarrez sans carte bancaire sur l'offre gratuite Starter. {VAT_MENTION_FRANCHISE}.
                </p>

                <div className="pt-1 flex justify-center">
                  <BillingToggle billingCycle={billingCycle} onChange={setBillingCycle} />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-7 items-stretch max-w-5xl mx-auto">
                {/* 1. Starter */}
                <div className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 flex flex-col justify-between space-y-4 text-left shadow-sm">
                  <div className="space-y-3">
                    <h3 className="text-lg sm:text-xl font-bold text-slate-900">Starter</h3>
                    <div className="flex items-baseline gap-1">
                      <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 font-mono">0 €</span>
                      <span className="text-xs text-slate-600 font-medium">/mois</span>
                    </div>
                    <hr className="border-slate-100" />
                    <ul className="space-y-2 text-xs text-slate-800 font-medium">
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Jusqu'à 3 factures et devis par mois</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Jusqu'à 3 clients actifs</span>
                      </li>
                      {isWhatsAppStarterEnabled() && (
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                          <span>3 factures créées par WhatsApp par mois</span>
                        </li>
                      )}
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Export PDF avec mentions légales essentielles</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Recherche SIRET automatique</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Sans engagement, sans carte bancaire</span>
                      </li>
                    </ul>
                  </div>

                  <div>
                    <Link to="/signup?plan=starter" onClick={() => trackCtaClick("tarifs")} className="block w-full">
                      <button className={`${btnPrimary} w-full min-h-[44px] py-2.5 text-sm`}>
                        Créer mon compte gratuit
                      </button>
                    </Link>
                    <p className="text-[11px] text-slate-600 text-center mt-2">
                      Inscription immédiate sans carte bancaire.
                    </p>
                  </div>
                </div>

                {/* 2. Solo */}
                <div className="p-5 sm:p-6 rounded-2xl bg-blue-50/50 border-2 border-blue-600 flex flex-col justify-between space-y-4 text-left relative shadow-md">
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-3.5 py-1 rounded-full bg-blue-700 text-white text-[11px] font-black uppercase tracking-wider shadow-sm whitespace-nowrap">
                    {PLANS_DATA.solo.badge}
                  </div>

                  <div className="space-y-3 pt-1">
                    <div>
                      <h3 className="text-lg sm:text-xl font-bold text-slate-900">Solo</h3>
                      <p className="text-xs text-slate-700 font-medium mt-0.5">
                        Facturation illimitée, déclarations et relances
                      </p>
                    </div>

                    <div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl sm:text-4xl font-extrabold text-blue-700 font-mono">
                          {billingCycle === "annual" ? `${PLANS_DATA.solo.pricing.annualTotal} €` : "8,90 €"}
                        </span>
                        <span className="text-xs text-slate-700 font-medium">/ {billingCycle === "annual" ? "an" : "mois"}</span>
                      </div>
                      {billingCycle === "annual" ? (
                        <p className="text-xs font-bold text-emerald-700 mt-1">
                          Soit {PLANS_DATA.solo.pricing.annualMonthlyEquivFormatted} / mois ({PLANS_DATA.solo.pricing.annualSavingsFormatted} d'économie)
                        </p>
                      ) : (
                        <p className="text-xs text-slate-600 mt-1">
                          Facturé 8,90 € / mois sans engagement
                        </p>
                      )}
                    </div>

                    <hr className="border-blue-200" />

                    <ul className="space-y-2 text-xs text-slate-900 font-medium">
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span><strong>Factures et devis illimités</strong></span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Clients et catalogue illimités</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Estimation des cotisations URSSAF et seuil TVA</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Livre des recettes chronologique et export CSV</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Relances impayés automatiques par e-mail</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Réponse par e-mail sous 24 h ouvrées</span>
                      </li>
                    </ul>
                  </div>

                  <div>
                    <Link
                      to={user ? "/settings?tab=plans" : `/signup?plan=solo&billing=${billingCycle}`}
                      onClick={() => trackCtaClick("tarifs")}
                      className="block w-full"
                    >
                      <button className={`${btnPrimary} w-full min-h-[44px] py-3 text-sm sm:text-base`}>
                        {isTrialEligible ? "Essayer Solo 14 jours" : "Choisir Solo"}
                      </button>
                    </Link>
                    <p className="text-[11px] text-slate-600 text-center mt-2">
                      {isTrialEligible
                        ? "Redirection vers Stripe : 14 jours d'essai offerts pour un premier abonnement (0 € prélevé aujourd'hui), résiliable à tout moment depuis vos paramètres."
                        : "Paiement immédiat via Stripe, résiliable à tout moment depuis vos paramètres."}
                    </p>
                  </div>
                </div>

                {/* 3. Pro */}
                <div className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 flex flex-col justify-between space-y-4 text-left shadow-sm">
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between">
                        <h3 className="text-lg sm:text-xl font-bold text-slate-900">Pro</h3>
                        {billingCycle === "annual" && (
                          <span className="bg-blue-50 text-blue-700 font-bold text-[11px] px-2 py-0.5 rounded-full border border-blue-200">
                            -{PLANS_DATA.pro.pricing.discountBadgePercent}%
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-700 font-medium mt-0.5">
                        Paiement en ligne par carte et assistant IA
                      </p>
                    </div>

                    <div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 font-mono">
                          {billingCycle === "annual" ? `${PLANS_DATA.pro.pricing.annualTotal} €` : "12,90 €"}
                        </span>
                        <span className="text-xs text-slate-600 font-medium">/ {billingCycle === "annual" ? "an" : "mois"}</span>
                      </div>
                      {billingCycle === "annual" ? (
                        <p className="text-xs font-bold text-emerald-700 mt-1">
                          Soit {PLANS_DATA.pro.pricing.annualMonthlyEquivFormatted} / mois ({PLANS_DATA.pro.pricing.annualSavingsFormatted} d'économie)
                        </p>
                      ) : (
                        <p className="text-xs text-slate-600 mt-1">
                          Facturé 12,90 € / mois sans engagement
                        </p>
                      )}
                    </div>

                    <hr className="border-slate-100" />

                    <ul className="space-y-2 text-xs text-slate-800 font-medium">
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span><strong>Toutes les fonctionnalités Solo incluses</strong></span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Paiement en ligne par carte (Stripe Connect)</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Assistant IA Bylz Copilot (Web et WhatsApp)</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Importation locale de factures PDF historiques</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-blue-700 flex-shrink-0" />
                        <span>Réponse par e-mail sous 24 h ouvrées</span>
                      </li>
                    </ul>
                  </div>

                  <div>
                    <Link
                      to={user ? "/settings?tab=plans" : `/signup?plan=pro&billing=${billingCycle}`}
                      onClick={() => trackCtaClick("tarifs")}
                      className="block w-full"
                    >
                      <button className={`${btnPrimary} w-full min-h-[44px] py-3 text-sm sm:text-base`}>
                        {isTrialEligible ? "Essayer Pro 14 jours" : "Choisir Pro"}
                      </button>
                    </Link>
                    <p className="text-[11px] text-slate-600 text-center mt-2">
                      {isTrialEligible
                        ? "Redirection vers Stripe : 14 jours d'essai offerts pour un premier abonnement (0 € prélevé aujourd'hui), résiliable à tout moment depuis vos paramètres."
                        : "Paiement immédiat via Stripe, résiliable à tout moment depuis vos paramètres."}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* ========================================================= */}
          {/* 8. INFORMATION FACTURATION ÉLECTRONIQUE                   */}
          {/* ========================================================= */}
          <section className="py-6 sm:py-8 bg-blue-900 text-white border-y border-blue-800 px-4 sm:px-6 lg:px-8">
            <div className="max-w-5xl mx-auto text-center space-y-1.5 sm:space-y-2">
              <p className="text-xs sm:text-base font-bold text-white flex items-center justify-center gap-2">
                <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5 text-blue-300 flex-shrink-0" />
                <span>Facturation électronique : mentions légales essentielles pré-remplies dès aujourd'hui, format Factur-X en préparation.</span>
              </p>
              <p className="text-xs sm:text-sm text-blue-100">
                Bylz ne remplace pas une plateforme de réception de factures électroniques.{" "}
                <Link to="/facturation-electronique" className="underline hover:text-white font-medium ml-1">
                  En savoir plus sur la réforme
                </Link>
              </p>
            </div>
          </section>

          {/* ========================================================= */}
          {/* 9. FAQ                                                    */}
          {/* ========================================================= */}
          <section id="faq" className="py-8 md:py-16 bg-slate-50 border-b border-slate-200 px-4 sm:px-6 lg:px-8">
            <div className="max-w-7xl mx-auto space-y-5 md:space-y-10">
              <div className="text-center max-w-3xl mx-auto space-y-2">
                <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
                  Questions fréquentes
                </h2>
                <p className="text-slate-700 text-xs sm:text-base">
                  Des réponses claires sur les tarifs, le périmètre et le fonctionnement de Bylz.
                </p>
              </div>

              <div className="max-w-3xl mx-auto space-y-3">
                {HOME_FAQS.map((faq, idx) => {
                  const isOpen = openFaqIndex === idx;
                  return (
                    <div
                      key={faq.q}
                      className="rounded-xl sm:rounded-2xl border border-slate-200 bg-white overflow-hidden transition-all shadow-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                        className="w-full min-h-[48px] py-3.5 px-4 sm:py-4 sm:px-6 text-left flex items-center justify-between gap-3 sm:gap-4 font-bold text-slate-900 text-xs sm:text-base hover:bg-slate-50 transition-colors"
                        aria-expanded={isOpen}
                      >
                        <span>{faq.q}</span>
                        <ChevronDown
                          className={`w-4 h-4 sm:w-5 sm:h-5 text-slate-600 transition-transform duration-200 flex-shrink-0 ${
                            isOpen ? "rotate-180 text-blue-700" : ""
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="px-4 sm:px-6 pb-4 sm:pb-5 pt-2 text-xs sm:text-sm text-slate-700 leading-relaxed border-t border-slate-100 bg-slate-50/50">
                          {faq.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="text-center pt-1">
                <p className="text-xs sm:text-sm text-slate-700">
                  Une question spécifique ?{" "}
                  <Link to="/contact" className="text-blue-700 hover:text-blue-900 font-bold underline">
                    Contactez notre support par e-mail
                  </Link>
                </p>
              </div>
            </div>
          </section>

          {/* ========================================================= */}
          {/* 10. APPEL FINAL                                           */}
          {/* ========================================================= */}
          <section className="py-8 md:py-16 px-4 sm:px-6 lg:px-8 bg-white">
            <div className="max-w-5xl mx-auto rounded-2xl sm:rounded-3xl bg-[#011142] text-white p-6 sm:p-12 text-center space-y-4 sm:space-y-5 shadow-xl border border-blue-900/40">
              <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
                Gérez votre micro-entreprise au même endroit
              </h2>
              <p className="text-slate-200 text-xs sm:text-base max-w-2xl mx-auto leading-relaxed">
                Démarrez gratuitement avec 3 factures par mois et 3 clients actifs, mentions légales pré-remplies incluses. Sans carte bancaire et sans engagement.
              </p>
              <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
                <Link to="/signup" onClick={() => trackCtaClick("bas de page")} className="w-full sm:w-auto">
                  <button className="w-full sm:w-auto min-h-[48px] px-6 sm:px-8 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-sm sm:text-base shadow-lg transition-all">
                    Créer mon compte gratuit
                  </button>
                </Link>
                <Link to="/essai" onClick={() => trackCtaClick("bas de page")} className="w-full sm:w-auto">
                  <button className="w-full sm:w-auto min-h-[48px] px-5 sm:px-6 py-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-sm sm:text-base border border-white/20 transition-all">
                    Tester sans compte
                  </button>
                </Link>
              </div>
              <p className="text-xs text-slate-300">
                Offre Starter gratuite jusqu'à 3 factures/mois • Sans carte bancaire • Sans engagement
              </p>
            </div>
          </section>
        </main>

        <MarketingFooter />
      </div>
    </>
  );
}
