import { useState } from "react";
import { Calculator, CheckCircle2, AlertTriangle, ShieldAlert } from "lucide-react";
import { SEO } from "../../components/seo/SEO";
import { SEO_METADATA } from "../../lib/seoMeta";
import { MarketingNavbar } from "../../components/marketing/MarketingNavbar";
import { MarketingFooter } from "../../components/marketing/MarketingFooter";
import { TrustBadgesRow } from "../../components/marketing/TrustBadgesRow";
import { VAT_THRESHOLDS_2026, MICRO_CA_CEILINGS_2026 } from "../../lib/fiscalRates";

export function SimulateurTvaPage() {
  const [ca, setCa] = useState<number>(32500);
  const [activity, setActivity] = useState<"service" | "vente">("service");

  const currentThreshold =
    activity === "vente" ? VAT_THRESHOLDS_2026.sales : VAT_THRESHOLDS_2026.services;
  const maxCaSlider =
    activity === "vente" ? MICRO_CA_CEILINGS_2026.sales : MICRO_CA_CEILINGS_2026.services;

  const percentBase = Math.round((ca / currentThreshold.base) * 100);
  const isBaseExceeded = ca > currentThreshold.base;
  const isMajoreExceeded = ca > currentThreshold.majore;

  const calculatorSchema = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "Simulateur Plafond TVA Micro-Entreprise 2026",
    applicationCategory: "BusinessApplication",
    description:
      "Simulateur gratuit d'estimation pour vérifier l'approche des seuils de franchise de TVA en micro-entreprise.",
    url: "https://bylz.fr/outils/simulateur-seuil-tva",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "EUR",
      availability: "https://schema.org/InStock",
    },
  };

  return (
    <div className="min-h-screen bg-white text-slate-900 selection:bg-blue-600/20 selection:text-blue-900 font-sans">
      <SEO
        title={SEO_METADATA["/outils/simulateur-seuil-tva"].title}
        description={SEO_METADATA["/outils/simulateur-seuil-tva"].description}
        canonical={SEO_METADATA["/outils/simulateur-seuil-tva"].canonical}
        jsonLd={calculatorSchema}
      />

      <MarketingNavbar theme="light" />

      <main id="main-content" className="pt-32 pb-24">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          {/* Header */}
          <div className="text-center max-w-3xl mx-auto space-y-4">
            <div className="inline-flex items-center space-x-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-blue-800 text-xs font-bold shadow-xs">
              <Calculator className="w-4 h-4 text-blue-700" aria-hidden="true" />
              <span>Estimation des plafonds TVA 2026</span>
            </div>
            <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-slate-900">
              Simulateur Seuil de Franchise de TVA 2026
            </h1>
            <p className="text-base text-slate-600 leading-relaxed font-medium">
              Obtenez une estimation de votre positionnement par rapport aux seuils de franchise en base de TVA (services et vente).
            </p>
          </div>

          {/* Main Card */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-10 shadow-lg space-y-8">
            {/* Input CA */}
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label htmlFor="tva-ca-input" className="text-sm font-extrabold text-slate-900">
                  Chiffre d'Affaires Cumulé de l'Année
                </label>
                <div className="flex items-center space-x-2">
                  <input
                    id="tva-ca-input"
                    type="number"
                    min={0}
                    value={ca}
                    onChange={(e) => setCa(Math.max(0, Number(e.target.value)))}
                    aria-label="Chiffre d'Affaires cumulé annuel en euros"
                    className="w-36 bg-slate-50 border border-blue-300 rounded-xl px-3 py-2 text-right tabular-nums font-black text-blue-700 text-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <span className="font-bold text-slate-900 text-sm">€</span>
                </div>
              </div>

              <div>
                <label htmlFor="tva-ca-range" className="sr-only">
                  Curseur du chiffre d'affaires cumulé annuel (maximum {maxCaSlider.toLocaleString("fr-FR")} €)
                </label>
                <input
                  id="tva-ca-range"
                  type="range"
                  min={0}
                  max={maxCaSlider}
                  step={500}
                  value={Math.min(ca, maxCaSlider)}
                  onChange={(e) => setCa(Number(e.target.value))}
                  aria-label={`Curseur du chiffre d'affaires cumulé annuel (maximum ${maxCaSlider.toLocaleString("fr-FR")} euros)`}
                  className="w-full h-3 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-blue-600"
                />
                <div className="flex justify-between text-[11px] font-medium text-slate-500 mt-1">
                  <span>0 €</span>
                  <span>
                    Seuil base : {currentThreshold.base.toLocaleString("fr-FR")} € · Majoré : {currentThreshold.majore.toLocaleString("fr-FR")} €
                  </span>
                  <span>{maxCaSlider.toLocaleString("fr-FR")} €</span>
                </div>
              </div>
            </div>

            {/* Activity Selector */}
            <div className="space-y-2">
              <span id="tva-activity-label" className="block text-sm font-extrabold text-slate-900">
                Secteur d'Activité
              </span>
              <div
                role="group"
                aria-labelledby="tva-activity-label"
                className="grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                <button
                  type="button"
                  aria-pressed={activity === "service"}
                  onClick={() => setActivity("service")}
                  className={`p-4 rounded-2xl border text-left font-bold text-xs min-h-[44px] transition-all ${
                    activity === "service"
                      ? "bg-blue-50 border-blue-600 text-blue-900 shadow-xs"
                      : "bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                  }`}
                >
                  <p className="text-sm font-bold">Prestations de Services & Libéral</p>
                  <p className="text-[11px] text-slate-700 mt-1">
                    Seuil base : {VAT_THRESHOLDS_2026.services.base.toLocaleString("fr-FR")} € | Seuil majoré : {VAT_THRESHOLDS_2026.services.majore.toLocaleString("fr-FR")} €
                  </p>
                </button>
                <button
                  type="button"
                  aria-pressed={activity === "vente"}
                  onClick={() => setActivity("vente")}
                  className={`p-4 rounded-2xl border text-left font-bold text-xs min-h-[44px] transition-all ${
                    activity === "vente"
                      ? "bg-blue-50 border-blue-600 text-blue-900 shadow-xs"
                      : "bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                  }`}
                >
                  <p className="text-sm font-bold">Vente de Marchandises</p>
                  <p className="text-[11px] text-slate-700 mt-1">
                    Seuil base : {VAT_THRESHOLDS_2026.sales.base.toLocaleString("fr-FR")} € | Seuil majoré : {VAT_THRESHOLDS_2026.sales.majore.toLocaleString("fr-FR")} €
                  </p>
                </button>
              </div>
            </div>

            {/* Gauge */}
            <div
              className={`p-6 rounded-2xl border space-y-4 ${
                isMajoreExceeded
                  ? "bg-rose-50 border-rose-200 text-rose-900"
                  : isBaseExceeded
                  ? "bg-amber-50 border-amber-200 text-amber-900"
                  : "bg-emerald-50 border-emerald-200 text-emerald-900"
              }`}
            >
              <div className="flex items-center justify-between font-extrabold text-sm">
                <span className="flex items-center gap-2">
                  {isMajoreExceeded ? (
                    <ShieldAlert className="w-5 h-5 text-rose-700" aria-hidden="true" />
                  ) : isBaseExceeded ? (
                    <AlertTriangle className="w-5 h-5 text-amber-700" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 text-emerald-700" aria-hidden="true" />
                  )}
                  Estimation d'Approche du Seuil de Base
                </span>
                <span className="tabular-nums text-lg font-black">{percentBase}%</span>
              </div>

              <div className="w-full bg-slate-200 rounded-full h-4 overflow-hidden shadow-inner">
                <div
                  className={`h-4 rounded-full transition-all duration-500 ${
                    isMajoreExceeded
                      ? "bg-rose-600"
                      : isBaseExceeded
                      ? "bg-amber-600"
                      : "bg-emerald-600"
                  }`}
                  style={{ width: `${Math.min(percentBase, 100)}%` }}
                />
              </div>

              <div className="text-xs space-y-2 pt-2 border-t border-slate-200/60 font-semibold">
                {isMajoreExceeded ? (
                  <p className="text-rose-900">
                    <strong>Estimation : seuil majoré dépassé ({currentThreshold.majore.toLocaleString("fr-FR")} €).</strong> Vous devenez redevable de la TVA dès le 1er jour du mois de dépassement. Vos factures doivent appliquer la TVA.
                  </p>
                ) : isBaseExceeded ? (
                  <p className="text-amber-900">
                    <strong>Estimation : seuil de base franchi ({currentThreshold.base.toLocaleString("fr-FR")} €).</strong> Vous bénéficiez de la tolérance jusqu'à la fin de l'année tant que vous ne dépassez pas le seuil majoré de {currentThreshold.majore.toLocaleString("fr-FR")} €.
                  </p>
                ) : (
                  <p className="text-emerald-900">
                    <strong>Estimation : franchise en base active.</strong> Vos factures doivent comporter la mention légale : <em>« TVA non applicable, art. 293 B du CGI »</em>.
                  </p>
                )}
                <p className="text-[11px] font-normal opacity-80">
                  Estimation indicative pour une année complète d'activité (en cas de début d'activité en cours d'année, le seuil s'apprécie au prorata temporis).
                </p>
              </div>
            </div>
          </div>

          <TrustBadgesRow />
        </div>
      </main>

      <MarketingFooter theme="light" />
    </div>
  );
}
