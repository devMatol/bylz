import { Link } from "react-router-dom";
import {
  FileText,
  Users,
  BookOpen,
  LayoutDashboard,
  Calculator,
  BellRing,
  Bot,
  Upload,
  CreditCard,
  FileCheck,
  Sliders,
  CheckCircle2,
  ArrowRight,
  type LucideIcon,
} from "lucide-react";
import { SEO } from "../components/seo/SEO";
import { SEO_METADATA } from "../lib/seoMeta";
import { PLANS_DATA } from "../lib/plansData";
import { useAuth } from "../contexts/AuthContext";
import { trackCtaClick } from "../lib/analytics";
import { MarketingNavbar } from "../components/marketing/MarketingNavbar";
import { MarketingFooter } from "../components/marketing/MarketingFooter";
import { TrustBadgesRow } from "../components/marketing/TrustBadgesRow";
import { Button } from "../components/ui/Button";

export interface FeatureModuleBlockData {
  id: string;
  icon: LucideIcon;
  offerLabel: string;
  title: string;
  description: string[];
  bullets: [string, string, string];
  demoTo?: string;
  signupTo: string;
  highlight?: boolean;
  isProOffer?: boolean;
  image?: string;
  imageAlt?: string;
}

const CORE_MODULES: FeatureModuleBlockData[] = [
  {
    id: "devis-factures",
    icon: FileText,
    offerLabel: "Inclus dans tous les plans (illimité)",
    title: "Devis et factures PDF",
    description: [
      "Créez des devis et factures en quelques clics avec vos coordonnées, votre logo et vos conditions de règlement. Les mentions légales essentielles pour micro-entreprise (mention EI, franchise en base de TVA art. 293 B ou taux saisis, pénalités de retard) sont insérées automatiquement.",
      "Lorsque votre client accepte un devis, transformez-le en facture en un clic avec une numérotation chronologique continue.",
    ],
    bullets: [
      "Numérotation séquentielle sans rupture à la validation (DEV, FAC, AV)",
      "Transformation d'un devis accepté en facture sans ressaisie",
      "Envoi par e-mail au client ou téléchargement PDF immédiat",
    ],
    demoTo: "/essai?tab=invoice",
    signupTo: "/signup",
  },
  {
    id: "clients",
    icon: Users,
    offerLabel: "Inclus dans tous les plans (illimité)",
    title: "Clients et recherche SIRET",
    description: [
      "Centralisez vos clients particuliers (B2C) et professionnels (B2B) dans un répertoire dédié. Pour une entreprise, saisissez le numéro SIRET afin de pré-remplir automatiquement la raison sociale et l'adresse depuis la base officielle.",
      "Chaque fiche client regroupe le chiffre d'affaires facturé et l'historique complet de ses documents.",
    ],
    bullets: [
      "Complétion automatique des coordonnées via numéro SIRET",
      "Fiches séparées pour clients professionnels et particuliers",
      "Historique des factures et montant total facturé par client",
    ],
    demoTo: "/essai?tab=clients",
    signupTo: "/signup",
  },
  {
    id: "catalogue",
    icon: BookOpen,
    offerLabel: "Inclus dans tous les plans",
    title: "Catalogue de prestations et produits",
    description: [
      "Enregistrez une fois vos prestations de services et vos produits avec leur description, leur nature (service ou vente) et leur prix unitaire hors taxes.",
      "Au moment d'éditer un devis ou une facture, insérez vos lignes enregistrées en un clic sans retaper vos tarifs habituels.",
    ],
    bullets: [
      "Distinction automatique entre prestations de service et ventes de marchandises",
      "Insertion directe dans n'importe quel devis ou facture en cours",
      "Recherche rapide par nom et mise à jour des tarifs à tout moment",
    ],
    demoTo: "/essai?tab=catalog",
    signupTo: "/signup",
  },
  {
    id: "suivi",
    icon: LayoutDashboard,
    offerLabel: "Inclus dans tous les plans",
    title: "Suivi des devis, factures et paiements",
    description: [
      "Visualisez en un coup d'œil vos devis en cours (brouillon, envoyé, accepté, refusé) et le statut de chaque facture (brouillon, en attente, en retard, partiellement payée, payée).",
      "Enregistrez un règlement total ou partiel (virement, carte ou chèque) et partagez un lien de consultation sécurisé avec vos clients.",
    ],
    bullets: [
      "Filtres par statut et alertes visuelles sur les échéances dépassées",
      "Enregistrement des encaissements complets ou partiels en quelques secondes",
      "Page de consultation dédiée et sécurisée pour chaque document partagé",
    ],
    demoTo: "/essai?tab=dashboard",
    signupTo: "/signup",
  },
  {
    id: "declarations",
    icon: Calculator,
    offerLabel: "Inclus dans tous les plans",
    title: "Déclarations : cotisations estimées, seuil de TVA et livre des recettes",
    description: [
      "Bylz suit votre chiffre d'affaires encaissé pour calculer une estimation indicative de vos cotisations sociales URSSAF selon votre activité (BNC ou BIC), mois par mois ou trimestre par trimestre, avec vos dates limites de déclaration.",
      "Une jauge surveille l'approche des seuils de franchise en base de TVA (37 500 € en services, 85 000 € en vente), tandis que votre livre chronologique des recettes reste exportable en CSV.",
    ],
    bullets: [
      "Estimation indicative des cotisations URSSAF 2026 (mensuelle ou trimestrielle)",
      "Jauge de suivi du seuil de TVA avec prise en compte du CA antérieur saisi",
      "Livre des recettes chronologique et registre des achats exportables en CSV",
    ],
    demoTo: "/essai?tab=dashboard",
    signupTo: "/signup",
  },
  {
    id: "relances",
    icon: BellRing,
    offerLabel: "Manuelles : tous plans · Automatiques : Solo & Pro",
    title: "Relances manuelles et automatiques des impayés",
    description: [
      "Ne laissez plus passer une facture arrivée à échéance. Depuis la fiche d'une facture en attente ou en retard, envoyez un rappel par e-mail pré-rédigé et modifiable en un clic, inclus dès le plan gratuit Starter.",
      "Avec les plans Solo et Pro, activez les relances automatiques programmées (J+7, J+14, J+30) et consultez l'historique des envois, avec possibilité de pause sur une facture précise.",
    ],
    bullets: [
      "Rappels manuels en 1 clic avec e-mail pré-rédigé inclus dans Starter",
      "Relances automatiques J+7, J+14 et J+30 avec les offres Solo et Pro",
      "Historique complet des relances envoyées et désactivation par facture",
    ],
    demoTo: "/essai",
    signupTo: "/signup?plan=solo",
  },
  {
    id: "assistant-ia",
    icon: Bot,
    offerLabel: `Web : Starter (10/mois), Solo (50/mois), Pro (illimité) · WhatsApp : Pro`,
    title: "Assistant IA Bylz Copilot (Application Web et WhatsApp)",
    description: [
      "Bylz Copilot est intégré dans l'application web dès le plan gratuit Starter (10 demandes/mois), élargi en Solo (50 demandes/mois) et illimité en Pro, avec accès sur WhatsApp (texte et notes vocales) inclus dans l'offre Pro.",
      "Décrivez ce que vous voulez facturer : l'assistant prépare un brouillon de devis ou de facture modifiable avant validation, et répond à vos questions sur votre CA encaissé, vos factures en attente et l'estimation indicative de vos cotisations URSSAF.",
    ],
    bullets: [
      "Application web incluse dès Starter (10/mois), Solo (50/mois) et Pro (illimité)",
      "WhatsApp (texte et notes vocales) et validation avant numéro définitif (Pro : " + PLANS_DATA.pro.pricing.annualTotal + " €/an)",
      "Consultation rapide du CA encaissé, des factures en attente et de l'estimation URSSAF",
    ],
    signupTo: "/signup",
    highlight: true,
    isProOffer: true,
  },
];

const SECONDARY_FEATURES = [
  {
    icon: Upload,
    title: "Importation de factures PDF historiques",
    desc: "Glissez-déposez vos anciennes factures PDF dans le navigateur pour extraire client, SIRET, dates et montants et reconstituer votre historique annuel (offres Solo et Pro).",
  },
  {
    icon: CreditCard,
    title: "Paiement en ligne par carte bancaire",
    desc: "Reliez votre compte Stripe Connect pour afficher un bouton de paiement par carte sur la page publique de vos factures et passer automatiquement au statut Payée (offre Pro).",
  },
  {
    icon: FileCheck,
    title: "Avoirs et signature en ligne",
    desc: "Émettez un avoir total ou partiel depuis une facture validée et permettez à vos clients de signer vos devis en ligne depuis leur lien sécurisé (tous plans).",
  },
  {
    icon: Sliders,
    title: "Simulateurs gratuits en libre accès",
    desc: "Calculez vos cotisations estimées, vérifiez votre marge par rapport aux seuils de TVA ou créez un modèle PDF grâce à nos outils ouverts sans compte.",
  },
];

function FeatureModuleBlock({
  module,
  isTrialEligible,
  isAuthenticated,
}: {
  module: FeatureModuleBlockData;
  isTrialEligible: boolean;
  isAuthenticated: boolean;
}) {
  const Icon = module.icon;
  const isHighlight = Boolean(module.highlight);
  const proTarget = isAuthenticated ? "/settings?tab=plans" : "/signup?plan=pro&billing=annual";
  const proCtaLabel = isTrialEligible ? "Essayer le Plan Pro 14 jours" : "Choisir Pro";

  return (
    <section
      id={module.id}
      className={`scroll-mt-24 rounded-2xl sm:rounded-3xl border p-5 sm:p-8 transition-colors ${
        isHighlight
          ? "bg-[#011142] text-white border-blue-800 shadow-lg"
          : "bg-white text-slate-900 border-slate-200 shadow-xs"
      }`}
    >
      <div className={`grid grid-cols-1 ${module.image ? "lg:grid-cols-12" : "lg:grid-cols-12"} gap-6 lg:gap-8 items-start`}>
        {/* Colonne texte + actions */}
        <div className="lg:col-span-7 space-y-4 text-left">
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isHighlight
                  ? "bg-blue-600 text-white"
                  : "bg-blue-50 text-blue-700 border border-blue-200"
              }`}
            >
              <Icon className="w-5 h-5" />
            </div>
            <span
              className={`text-xs font-bold px-3 py-1 rounded-full ${
                isHighlight
                  ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/30"
                  : "bg-slate-100 text-slate-700 border border-slate-200"
              }`}
            >
              {module.offerLabel}
            </span>
          </div>

          <h2 className={`text-xl sm:text-2xl font-extrabold tracking-tight ${isHighlight ? "text-white" : "text-slate-900"}`}>
            {module.title}
          </h2>

          <div className="space-y-2.5">
            {module.description.map((paragraph, idx) => (
              <p
                key={idx}
                className={`text-sm sm:text-base leading-relaxed ${
                  isHighlight ? "text-slate-200" : "text-slate-700"
                }`}
              >
                {paragraph}
              </p>
            ))}
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            {module.isProOffer ? (
              <>
                <Link to={module.signupTo} className="w-full sm:w-auto">
                  <Button
                    variant="outline"
                    className="w-full sm:w-auto min-h-[44px] px-5 text-sm font-bold justify-center bg-white/10 hover:bg-white/20 text-white border-white/30"
                  >
                    Créer mon compte gratuit
                  </Button>
                </Link>
                <Link
                  to={proTarget}
                  onClick={() => trackCtaClick("tarifs")}
                  className="w-full sm:w-auto"
                >
                  <Button
                    variant="primary"
                    className="w-full sm:w-auto min-h-[44px] px-5 text-sm font-bold justify-center bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    <span>{proCtaLabel}</span>
                    <ArrowRight className="w-4 h-4 ml-1.5" />
                  </Button>
                </Link>
              </>
            ) : (
              <>
                {module.demoTo && (
                  <Link to={module.demoTo} className="w-full sm:w-auto">
                    <Button
                      variant="outline"
                      className={`w-full sm:w-auto min-h-[44px] px-5 text-sm font-bold justify-center ${
                        isHighlight
                          ? "bg-white/10 hover:bg-white/20 text-white border-white/30"
                          : "border-slate-300 text-slate-800 hover:bg-slate-50"
                      }`}
                    >
                      Essayer dans la démo
                    </Button>
                  </Link>
                )}
                <Link to={module.signupTo} className="w-full sm:w-auto">
                  <Button
                    variant="primary"
                    className={`w-full sm:w-auto min-h-[44px] px-5 text-sm font-bold justify-center ${
                      isHighlight
                        ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                        : "bg-blue-700 hover:bg-blue-800 text-white"
                    }`}
                  >
                    <span>Créer mon compte</span>
                    <ArrowRight className="w-4 h-4 ml-1.5" />
                  </Button>
                </Link>
              </>
            )}
          </div>
          {module.isProOffer && (
            <p className="text-[11px] text-slate-300 leading-relaxed">
              {isTrialEligible
                ? "Redirection vers Stripe : 14 jours d'essai offerts pour un premier abonnement (0 € prélevé aujourd'hui), résiliable à tout moment depuis vos paramètres."
                : "Paiement immédiat via Stripe, résiliable à tout moment depuis vos paramètres."}
            </p>
          )}
        </div>

        {/* Colonne points concrets (+ image optionnelle uniquement si fournie) */}
        <div className="lg:col-span-5 space-y-4">
          <div
            className={`rounded-2xl p-4 sm:p-5 border ${
              isHighlight
                ? "bg-slate-900/70 border-slate-700"
                : "bg-slate-50 border-slate-200"
            }`}
          >
            <h3
              className={`text-xs font-bold uppercase tracking-wider mb-3 ${
                isHighlight ? "text-slate-300" : "text-slate-600"
              }`}
            >
              Ce que vous faites concrètement
            </h3>
            <ul className="space-y-3 text-xs sm:text-sm">
              {module.bullets.map((bullet, bIdx) => (
                <li key={bIdx} className="flex items-start gap-2.5">
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      isHighlight ? "text-emerald-400" : "text-emerald-700"
                    }`}
                  />
                  <span className={isHighlight ? "text-slate-100" : "text-slate-800"}>
                    {bullet}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {module.image ? (
            <div className="rounded-2xl overflow-hidden border border-slate-200 bg-white">
              <img
                src={module.image}
                alt={module.imageAlt || module.title}
                className="w-full h-auto block"
                loading="lazy"
              />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function FeaturesPage() {
  const { user, profile } = useAuth();
  const isTrialEligible = !profile?.trial_used && !profile?.stripe_subscription_id;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 selection:bg-blue-600/20 selection:text-blue-900 font-sans overflow-x-hidden">
      <SEO
        title={SEO_METADATA["/fonctionnalites"].title}
        description={SEO_METADATA["/fonctionnalites"].description}
        canonical={SEO_METADATA["/fonctionnalites"].canonical}
      />

      <MarketingNavbar theme="light" />

      <main id="main-content">
        <section className="pt-24 sm:pt-32 pb-10 sm:pb-12 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8">
          <div className="max-w-6xl mx-auto">
          {/* Header */}
          <div className="text-center max-w-3xl mx-auto space-y-4">
            <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-slate-900 leading-tight">
              Tous les modules de Bylz pour gérer votre micro-entreprise
            </h1>
            <p className="text-sm sm:text-lg text-slate-700 font-normal leading-relaxed">
              De l'édition de devis et factures au suivi des paiements, aux déclarations URSSAF estimées et à l'assistant IA, chaque module est conçu pour travailler avec les autres sans ressaisie.
            </p>

            {/* Navigation rapide par ancre */}
            <nav aria-label="Accès direct aux modules" className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {CORE_MODULES.map((m) => (
                <a
                  key={m.id}
                  href={`#${m.id}`}
                  className="inline-flex items-center min-h-[36px] px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 text-slate-800 hover:text-blue-700 border border-slate-200 hover:border-blue-300 text-xs font-semibold transition-colors"
                >
                  {m.title}
                </a>
              ))}
              <a
                href="#et-aussi"
                className="inline-flex items-center min-h-[36px] px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 text-slate-800 hover:text-blue-700 border border-slate-200 hover:border-blue-300 text-xs font-semibold transition-colors"
              >
                Et aussi
              </a>
            </nav>
          </div>

          {/* 7 Blocs Modules */}
          </div>
        </section>

        <section className="py-10 sm:py-14 bg-slate-50 border-b border-slate-200 px-4 sm:px-6 lg:px-8">
          <div className="max-w-6xl mx-auto space-y-6 sm:space-y-8">
            {CORE_MODULES.map((module) => (
              <FeatureModuleBlock
                key={module.id}
                module={module}
                isTrialEligible={isTrialEligible}
                isAuthenticated={Boolean(user)}
              />
            ))}
          </div>
        </section>

        {/* Section Et aussi */}
        <section id="et-aussi" className="scroll-mt-24 py-10 sm:py-14 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8">
          <div className="max-w-6xl mx-auto space-y-5">
            <div className="space-y-1 text-left">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Et aussi
              </h2>
              <p className="text-xs sm:text-base text-slate-700">
                Des outils complémentaires disponibles dans l'application ou en accès libre pour vous faire gagner du temps.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
              {SECONDARY_FEATURES.map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="p-5 rounded-2xl bg-white border border-slate-200 space-y-2 text-left"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <h3 className="font-bold text-sm sm:text-base text-slate-900">
                        {feat.title}
                      </h3>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                      {feat.desc}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-3 text-xs sm:text-sm font-semibold text-blue-700">
              <Link to="/outils/simulateur-urssaf" className="underline hover:text-blue-900 py-1">
                Simulateur URSSAF 2026
              </Link>
              <Link to="/outils/simulateur-seuil-tva" className="underline hover:text-blue-900 py-1">
                Simulateur seuil de TVA
              </Link>
              <Link to="/outils/modele-facture-gratuit" className="underline hover:text-blue-900 py-1">
                Modèle de facture PDF gratuit
              </Link>
            </div>
          </div>
        </section>

        <section className="py-10 sm:py-16 bg-slate-50 px-4 sm:px-6 lg:px-8">
          <div className="max-w-6xl mx-auto space-y-10">
            <TrustBadgesRow />

            {/* CTA Banner */}
            <div className="bg-white border border-slate-200 rounded-3xl p-7 sm:p-10 text-center space-y-5 shadow-sm">
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900">
                Prêt à essayer l'outil par vous-même ?
              </h2>
              <p className="text-xs sm:text-sm text-slate-700 max-w-xl mx-auto leading-relaxed">
                Ouvrez la démo interactive sans inscription ou créez votre compte gratuit Starter (devis, factures et clients illimités, sans carte bancaire).
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                <Link to="/essai" className="w-full sm:w-auto">
                  <Button variant="outline" size="lg" className="w-full sm:w-auto min-h-[44px] px-7 py-3 text-sm font-bold border-slate-300 text-slate-800 hover:bg-slate-50">
                    Essayer dans la démo
                  </Button>
                </Link>
                <Link to="/signup" className="w-full sm:w-auto">
                  <Button variant="primary" size="lg" className="w-full sm:w-auto min-h-[44px] px-7 py-3 text-sm font-bold bg-blue-700 hover:bg-blue-800 text-white shadow-sm">
                    <span>Créer mon compte</span>
                    <ArrowRight className="w-4 h-4 ml-2" />
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter theme="light" />
    </div>
  );
}
