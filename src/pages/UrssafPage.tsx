import { useEffect, useState, useCallback } from "react";
import { Copy, ExternalLink, Check, Landmark, BarChart3, Calculator, BookOpen, ShieldAlert, Lock, Sparkles } from "lucide-react";
import { PageContainer } from "../components/layout/PageContainer";
import { Card } from "../components/ui/Card";
import { Skeleton } from "../components/ui/Skeleton";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/shared/EmptyState";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/ui/Toast";
import { canUseFeature } from "../lib/planLimits";
import { UpgradeModal } from "../components/shared/UpgradeModal";
import { LockedFeatureOverlay } from "../components/shared/LockedFeatureOverlay";
import { supabase } from "../lib/supabase";
import {
  computeUrssafPeriods,
  fetchUrssafDeclarations,
  markUrssafDeclared,
  isPurchaseInvoice,
  type UrssafPeriod,
} from "../lib/api";
import { computeFiscalMetrics, type FiscalLanding } from "../lib/fiscal";
import { ThresholdGaugeCard } from "../components/fiscal/ThresholdGaugeCard";
import { FiscalCharts } from "../components/fiscal/FiscalCharts";
import { TvaBreakdownCard } from "../components/fiscal/TvaBreakdownCard";
import { formatAmount, cn } from "../lib/utils";
import { isCompanyUrssafExempt } from "../lib/urssafChoice";
import { formatDateLong, todayISO } from "../lib/date";
import type { Payment, UrssafDeclaration } from "../types/database";

export function UrssafPage() {
  const { company, profile } = useAuth();
  const { toast } = useToast();
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);

  const canUseFiscalDashboard =
    profile?.plan === "solo" ||
    profile?.plan === "pro" ||
    (profile?.plan as string) === "unlimited" ||
    (profile?.plan as string) === "admin" ||
    profile?.is_admin === true ||
    profile?.admin_role === "super_admin" ||
    canUseFeature(profile?.plan, "fiscalDashboard");
  const isUrssafExempt = isCompanyUrssafExempt(company);
  const [activeTab, setActiveTab] = useState<"gauges" | "tva" | "urssaf">("gauges");
  const [dataView, setDataView] = useState<"total" | "electronic">("total");
  const [periods, setPeriods] = useState<UrssafPeriod[]>([]);
  const [fiscalMetrics, setFiscalMetrics] = useState<FiscalLanding | null>(null);
  const [allPayments, setAllPayments] = useState<Payment[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [pendingInvoices, setPendingInvoices] = useState<any[]>([]);
  const [monthlyData, setMonthlyData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!company) return;
    setLoading(true);
    try {
      // 1. Fetch invoices
      const { data: invoices, error } = await supabase
        .from("invoices")
        .select("*, clients(name)")
        .eq("company_id", company.id);
      if (error) throw error;

      let eligibleInvoices = invoices || [];
      if (dataView === "electronic") {
        eligibleInvoices = eligibleInvoices.filter(
          (i: any) =>
            i.ereporting_status === "submitted" ||
            i.ereporting_status === "confirmed" ||
            i.pa_status === "submitted" ||
            i.pa_status === "delivered" ||
            i.pa_status === "accepted" ||
            !!i.facturx_pdf_url
        );
      }

      const salesInvoices = eligibleInvoices.filter((i: any) => !isPurchaseInvoice(i));
      const salesInvoiceIds = salesInvoices.map((i: any) => i.id);
      let payments: Payment[] = [];
      if (salesInvoiceIds.length > 0) {
        const { data: pmt, error: pErr } = await supabase
          .from("payments")
          .select("*, invoices:invoices(number, type, pa_status, clients(name))")
          .in("invoice_id", salesInvoiceIds);
        if (pErr) throw pErr;
        payments = ((pmt || []) as any[]).filter((p) => !isPurchaseInvoice(p.invoices || {}));
      }

      // Filter pending sales vs purchases
      const pendingSales = salesInvoices.filter((i: any) => i.type !== "credit_note" && i.status !== "paid");
      const purchaseList = eligibleInvoices
        .filter((i: any) => isPurchaseInvoice(i))
        .map((i: any) => ({
          ...i,
          client_name: i.supplier_name || i.clients?.name || "Fournisseur",
        }));

      setAllPayments(payments);
      setPendingInvoices(pendingSales);
      setPurchases(purchaseList);

      // Compute Fiscal Metrics
      const metrics = computeFiscalMetrics(
        company.activity_type,
        payments,
        pendingSales,
        purchaseList,
        company.vat_regime
      );
      setFiscalMetrics(metrics);

      // Compute Monthly Chart Data
      const monthNames = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"];
      const currentYear = new Date().getFullYear();
      const chartPoints = monthNames.map((month, idx) => {
        const monthCa = payments
          .filter((p) => {
            const d = new Date(p.paid_at || (p as any).created_at || new Date());
            return d.getFullYear() === currentYear && d.getMonth() === idx;
          })
          .reduce((sum, p) => sum + Number(p.amount || 0), 0);
        return { month, ca: monthCa };
      });
      setMonthlyData(chartPoints);

      // URSSAF periods (micro-entreprise / entreprises concernées uniquement)
      if (!isUrssafExempt) {
        const declarations: UrssafDeclaration[] = await fetchUrssafDeclarations(company.id);
        const computed = computeUrssafPeriods(
          company.created_at,
          company.urssaf_frequency,
          payments,
          declarations,
          company.activity_type
        );
        setPeriods(computed);
      } else {
        setPeriods([]);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur de chargement des données fiscales", "danger");
    } finally {
      setLoading(false);
    }
  }, [company, dataView, isUrssafExempt, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!company) return null;

  const currentPeriod = periods.find((p) => !p.declared);
  const pastPeriods = periods;

  async function handleCopyAmount(amount: number) {
    try {
      await navigator.clipboard.writeText(String(amount.toFixed(2)));
      toast("Montant copié dans le presse-papiers", "success");
    } catch {
      toast("Copie impossible", "danger");
    }
  }

  async function handleDeclare(period: UrssafPeriod) {
    if (!company) return;
    setBusy(true);
    try {
      await markUrssafDeclared(company.id, period, company.activity_type);
      toast("Période marquée comme déclarée", "success");
      void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageContainer
      title="Pilotage Fiscal & Déclarations"
      subtitle="Suivi des plafonds, prévisionnel de TVA et déclarations"
    >
      <div className="relative">
        <div
          className={cn(
            "transition-all duration-300",
            !canUseFiscalDashboard && "blur-md pointer-events-none select-none opacity-50 max-h-[640px] overflow-hidden"
          )}
        >
          {/* Primary Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4 mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("gauges")}
            className={cn(
              "flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold transition-all",
              activeTab === "gauges"
                ? "bg-primary text-white shadow-md shadow-primary/20"
                : "bg-surface-hover text-muted hover:text-text"
            )}
          >
            <BarChart3 className="w-4 h-4" />
            <span>📊 Plafonds & Projections</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("tva")}
            className={cn(
              "flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold transition-all",
              activeTab === "tva"
                ? "bg-primary text-white shadow-md shadow-primary/20"
                : "bg-surface-hover text-muted hover:text-text"
            )}
          >
            <Calculator className="w-4 h-4" />
            <span>💶 TVA & Déclarations</span>
          </button>



          {!isUrssafExempt && (
            <button
              type="button"
              onClick={() => setActiveTab("urssaf")}
              className={cn(
                "flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold transition-all",
                activeTab === "urssaf"
                  ? "bg-primary text-white shadow-md shadow-primary/20"
                  : "bg-surface-hover text-muted hover:text-text"
              )}
            >
              <Landmark className="w-4 h-4" />
              <span>🏦 Cotisations URSSAF</span>
            </button>
          )}
        </div>

        {/* Data Scope Toggle */}
        <div className="flex rounded-pill border border-border p-0.5 bg-bg/80">
          <button
            type="button"
            onClick={() => setDataView("total")}
            title="Périmètre global : prend en compte toutes vos factures émises (PDF, dématérialisées ou papier)"
            className={cn(
              "px-3.5 min-h-[40px] sm:min-h-0 sm:h-7 rounded-pill text-xs font-semibold transition-all inline-flex items-center justify-center",
              dataView === "total"
                ? "bg-primary text-white font-bold shadow-xs"
                : "text-muted hover:text-text"
            )}
          >
            Toutes mes factures
          </button>
          <button
            type="button"
            onClick={() => setDataView("electronic")}
            title="Factures électroniques : uniquement les factures acheminées par voie électronique"
            className={cn(
              "px-3.5 min-h-[40px] sm:min-h-0 sm:h-7 rounded-pill text-xs font-semibold transition-all inline-flex items-center justify-center",
              dataView === "electronic"
                ? "bg-primary text-white font-bold shadow-xs"
                : "text-muted hover:text-text"
            )}
          >
            Factures électroniques
          </button>
        </div>
      </div>

      {loading ? (
        <Skeleton height="14rem" />
      ) : (
        <>
          {/* TAB 1: PLAFONDS & PROJECTIONS */}
          {activeTab === "gauges" && fiscalMetrics && (
            <div className="space-y-6">
              {/* Threshold Gauges Grid */}
              <div className={cn("grid grid-cols-1 gap-6", !isUrssafExempt && "lg:grid-cols-2")}>
                {!isUrssafExempt && (
                  <ThresholdGaugeCard
                    title="Plafond Chiffre d'Affaires Micro-Entreprise"
                    subtitle={fiscalMetrics.caConfig.taxBoxLabel}
                    currentValue={fiscalMetrics.ytdCollected}
                    thresholdLimit={fiscalMetrics.caConfig.caCeiling}
                    projectedValue={fiscalMetrics.projectedEndYear}
                    status={fiscalMetrics.caStatus}
                  />
                )}

                {isUrssafExempt && company.vat_regime === "vat" ? (
                  <TvaBreakdownCard
                    tvaCollected={fiscalMetrics.tvaCollected}
                    tvaDeductible={fiscalMetrics.tvaDeductible}
                    tvaNetToPay={fiscalMetrics.tvaNetToPay}
                    isAssujetti={true}
                  />
                ) : (
                  <ThresholdGaugeCard
                    title="Seuil de Franchise en Base de TVA"
                    subtitle={`TVA non applicable jusqu'à ${fiscalMetrics.caConfig.tvaBase.toLocaleString("fr-FR")} € / Seuil majoré ${fiscalMetrics.caConfig.tvaMax.toLocaleString("fr-FR")} €`}
                    currentValue={fiscalMetrics.ytdCollected}
                    thresholdLimit={fiscalMetrics.caConfig.tvaBase}
                    projectedValue={fiscalMetrics.projectedEndYear}
                    status={fiscalMetrics.tvaStatus}
                    secondaryThreshold={fiscalMetrics.caConfig.tvaMax}
                    secondaryThresholdLabel="Seuil de majoration d'urgence"
                  />
                )}
              </div>

              {/* Visual Chart Component */}
              <FiscalCharts
                monthlyData={monthlyData}
                caThreshold={isUrssafExempt ? undefined : fiscalMetrics.caConfig.caCeiling}
              />
            </div>
          )}

          {/* TAB 2: TVA & DÉCLARATIONS */}
          {activeTab === "tva" && fiscalMetrics && (
            <div className="space-y-6">
              <TvaBreakdownCard
                tvaCollected={fiscalMetrics.tvaCollected}
                tvaDeductible={fiscalMetrics.tvaDeductible}
                tvaNetToPay={fiscalMetrics.tvaNetToPay}
                isAssujetti={company.vat_regime !== "franchise"}
              />

              {/* Suivi des seuils de franchise TVA */}
              <ThresholdGaugeCard
                title="Seuil de Franchise en Base de TVA"
                subtitle={`TVA non applicable jusqu'à ${fiscalMetrics.caConfig.tvaBase.toLocaleString("fr-FR")} € / Seuil majoré ${fiscalMetrics.caConfig.tvaMax.toLocaleString("fr-FR")} €`}
                currentValue={fiscalMetrics.ytdCollected}
                thresholdLimit={fiscalMetrics.caConfig.tvaBase}
                projectedValue={fiscalMetrics.projectedEndYear}
                status={fiscalMetrics.tvaStatus}
                secondaryThreshold={fiscalMetrics.caConfig.tvaMax}
                secondaryThresholdLabel="Seuil de majoration d'urgence"
              />
            </div>
          )}

          {/* TAB 4: COTISATIONS URSSAF */}
          {activeTab === "urssaf" && (
            company.structure !== "micro" ? (
              <Card className="p-8 text-center border border-dashed border-border rounded-2xl bg-surface/90 min-h-[300px] flex flex-col items-center justify-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center">
                  <Landmark className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-text">Déclarations de Cotisations Sociales</h3>
                <p className="text-xs text-muted max-w-md leading-relaxed">
                  Pour les sociétés au régime réel (<strong>{company.structure.toUpperCase()}</strong>), les charges sociales ne sont pas calculées de manière forfaitaire sur le chiffre d'affaires brut.
                </p>
                <p className="text-xs text-muted max-w-md leading-relaxed">
                  Elles doivent être déclarées et payées en fonction de la rémunération réelle versée au dirigeant (via la DSN pour le régime assimilé-salarié de la SASU/SAS, ou via les acomptes provisionnels de l'URSSAF Indépendants pour l'EURL/SARL).
                </p>
              </Card>
            ) : (
              <div className="space-y-6">
                {currentPeriod && (
                  <Card className="p-6 border border-border bg-surface/90">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
                      <div>
                        <p className="text-xs font-semibold text-muted uppercase tracking-wide mb-1">
                          Période courante de déclaration URSSAF
                        </p>
                        <h2 className="text-xl font-bold text-text">{currentPeriod.label}</h2>
                      </div>
                      <CountdownPill
                        dueDate={currentPeriod.dueDate}
                        declared={false}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                      <div className="p-4 rounded-xl bg-surface border border-border">
                        <p className="text-xs text-muted mb-1 font-medium">CA encaissé sur la période</p>
                        <p className="text-xl font-black text-text">
                          {formatAmount(currentPeriod.revenue)}
                        </p>
                      </div>
                      <div className="p-4 rounded-xl bg-surface border border-border">
                        <p className="text-xs text-muted mb-1 font-medium">Cotisations estimées</p>
                        <p className="text-xl font-black text-emerald-700 dark:text-emerald-400">
                          {formatAmount(currentPeriod.estimatedAmount)}
                        </p>
                        {currentPeriod.revenue === 0 && (
                          <p className="text-xs text-amber-800 dark:text-amber-400 mt-1 font-medium">
                            Rien à payer, mais la déclaration à 0 € est obligatoire
                          </p>
                        )}
                      </div>
                      <div className="p-4 rounded-xl bg-surface border border-border">
                        <p className="text-xs text-muted mb-1 font-medium">Date limite de déclaration</p>
                        <p className="text-xl font-bold text-text">
                          {formatDateLong(currentPeriod.dueDate)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        leftIcon={<Copy className="w-4 h-4" />}
                        onClick={() => handleCopyAmount(currentPeriod.estimatedAmount)}
                      >
                        Copier le montant
                      </Button>
                      <a
                        href="https://www.autoentrepreneur.urssaf.fr"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-card text-sm font-semibold border border-border text-text hover:bg-surface-hover transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                        Déclarer sur autoentrepreneur.urssaf.fr
                      </a>
                      {todayISO() >= currentPeriod.periodEnd ? (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          leftIcon={<Check className="w-4 h-4" />}
                          onClick={() => handleDeclare(currentPeriod)}
                          loading={busy}
                        >
                          Marquer comme déclaré
                        </Button>
                      ) : (
                        <span className="inline-flex items-center text-xs text-muted px-3 py-1.5 rounded-card bg-surface border border-border font-medium">
                          Déclaration disponible dès le 1er du mois suivant
                        </span>
                      )}
                    </div>
                  </Card>
                )}

                {/* History */}
                <Card className="p-6 border border-border bg-surface/90">
                  <h3 className="text-sm font-bold text-text mb-4">Historique des déclarations</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-border/80 text-muted uppercase font-bold">
                          <th className="py-2.5">Période</th>
                          <th className="py-2.5">CA déclaré</th>
                          <th className="py-2.5">Cotisations</th>
                          <th className="py-2.5">Date de paiement</th>
                          <th className="py-2.5">Statut</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/40 font-medium">
                        {periods.map((p) => (
                          <tr key={p.id} className="text-text hover:bg-surface-hover/30 transition-colors">
                            <td className="py-3 font-bold">{p.label}</td>
                            <td className="py-3">{formatAmount(p.revenue)}</td>
                            <td className="py-3 font-semibold text-emerald-700 dark:text-emerald-400">{formatAmount(p.estimatedAmount)}</td>
                            <td className="py-3 text-muted">{p.declaredAt ? formatDateLong(p.declaredAt) : "-"}</td>
                            <td className="py-3">
                              <PeriodStatus period={p} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            )
          )}
        </>
      )}
        </div>

        {/* Centered Upgrade Overlay for Starter */}
        {!canUseFiscalDashboard && (
          <div className="absolute inset-0 z-20 flex items-start sm:items-center justify-center pt-8 sm:pt-0 p-4">
            <LockedFeatureOverlay
              planBadge="PLAN SOLO ⚡"
              title="Débloquez vos Déclarations & Pilotage Fiscal"
              description={
                isUrssafExempt
                  ? "Suivez automatiquement votre chiffre d'affaires, votre TVA collectée et déductible et vos seuils de TVA."
                  : "Suivez automatiquement vos plafonds de franchise TVA (37 500 € en services, 85 000 € en vente), calculez vos cotisations URSSAF et générez vos déclarations en un clic."
              }
              buttonText="Débloquer le Plan Solo (14 jours offerts)"
              onUnlock={() => setUpgradeModalOpen(true)}
            />
          </div>
        )}
      </div>

      <UpgradeModal
        open={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        feature="fiscalDashboard"
      />
    </PageContainer>
  );
}

function PeriodStatus({ period }: { period: UrssafPeriod }) {
  if (period.declared) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-pill bg-success/15 text-success">
        <Check className="w-3 h-3" /> Déclaré
      </span>
    );
  }
  const today = todayISO();
  if (period.dueDate < today) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-pill bg-danger/15 text-danger">
        En retard
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-pill bg-surface-hover text-muted">
      À venir
    </span>
  );
}

function CountdownPill({ dueDate, declared }: { dueDate: string; declared: boolean }) {
  if (declared) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1 rounded-pill bg-success/15 text-success">
        <Check className="w-3 h-3" /> Déclaré
      </span>
    );
  }
  const today = todayISO();
  const isLate = today > dueDate;
  const days = Math.ceil(
    (new Date(dueDate).getTime() - new Date(today).getTime()) / 86400000
  );
  const absDays = Math.abs(days);
  if (isLate) {
    return (
      <span className="text-xs font-semibold px-3 py-1 rounded-pill bg-danger/15 text-danger">
        {`En retard (${absDays}j)`}
      </span>
    );
  }
  const color = absDays <= 3
    ? "bg-warning/15 text-warning"
    : "bg-surface-hover text-muted";
  return (
    <span className={cn("text-xs font-semibold px-3 py-1 rounded-pill", color)}>
      {`J-${absDays}`}
    </span>
  );
}
