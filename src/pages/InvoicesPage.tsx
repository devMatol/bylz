import { useEffect, useState, useCallback } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Receipt, Eye, Trash2, AlertTriangle, Upload, Send } from "lucide-react";
import { PageContainer } from "../components/layout/PageContainer";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { EmptyState } from "../components/shared/EmptyState";
import { SearchInput } from "../components/shared/SearchInput";
import { FilterPills } from "../components/shared/FilterPills";
import { StatusBadge } from "../components/shared/StatusBadge";
import { StatCard } from "../components/shared/StatCard";
import { Amount } from "../components/shared/Amount";
import { ConfirmModal } from "../components/documents/ConfirmModal";
import { ImportInvoiceModal } from "../components/documents/ImportInvoiceModal";
import { UpgradeModal } from "../components/shared/UpgradeModal";
import { FloatingActionButton } from "../components/ui/FloatingActionButton";
import { useAuth } from "../contexts/AuthContext";
import { canUseFeature } from "../lib/planLimits";
import { useToast } from "../components/ui/Toast";
import { useDebounce } from "../hooks/useDebounce";
import { fetchInvoices, fetchInvoiceStats, deleteInvoice, fetchBankTransactions, isPurchaseInvoice } from "../lib/api";
import { BankSyncSection } from "../components/settings/BankSyncSection";
import { formatDateShort } from "../lib/date";
import { cn, formatAmount } from "../lib/utils";
import {
  FACTPULSE_STATUS_META,
  getFactPulseStatusBadgeClass,
  getFactPulseStepStates,
} from "../lib/factpulseStatus";
import type { InvoiceStatus, InvoiceType, PaStatus } from "../types/database";

type Filter = InvoiceStatus | "all";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Toutes" },
  { id: "draft", label: "Brouillon" },
  { id: "pending", label: "En attente" },
  { id: "late", label: "En retard" },
  { id: "partially_paid", label: "Partiellement payées" },
  { id: "paid", label: "Payées" },
];

interface Row {
  id: string;
  number: string;
  client_name: string;
  client_type?: string;
  issue_date: string;
  due_date: string;
  total_ttc: number;
  paid_amount?: number | null;
  status: InvoiceStatus;
  pa_status?: PaStatus;
  type: InvoiceType;
  source_format?: string | null;
  facturx_pdf_url?: string | null;
  facturx_xml_url?: string | null;
}

export function InvoicesPage() {
  const { user, profile, company } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const isMatthias =
    user?.email?.toLowerCase() === "matthiasollivier123@gmail.com" ||
    profile?.email?.toLowerCase() === "matthiasollivier123@gmail.com";
  const [activeTab, setActiveTab] = useState<"sales" | "purchases" | "reconciliation">("sales");
  const [unmatchedCount, setUnmatchedCount] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const { status: receptionStatus } = getFactPulseStepStates(company);
  const receptionMeta = FACTPULSE_STATUS_META[receptionStatus];
  const [search, setSearch] = useState("");
  const debounced = useDebounce(search);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importUpgradeOpen, setImportUpgradeOpen] = useState(false);
  const canImportPdf = canUseFeature(profile?.plan, "pdfImport");
  const openPdfImport = () => {
    if (!canImportPdf) {
      setImportUpgradeOpen(true);
      return;
    }
    setImportOpen(true);
  };
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [stats, setStats] = useState<{
    totalFacture: number;
    enAttente: number;
    enRetard: number;
    encaisseMois: number;
  } | null>(null);

  const [dismissedHistory, setDismissedHistory] = useState(() => {
    return localStorage.getItem("bylz-dismiss-history-banner") === "true";
  });

  const handleDismissHistory = () => {
    localStorage.setItem("bylz-dismiss-history-banner", "true");
    setDismissedHistory(true);
  };

  useEffect(() => {
    if (params.get("import") === "true") {
      if (canImportPdf) {
        setImportOpen(true);
      } else {
        setImportUpgradeOpen(true);
      }
      const newParams = new URLSearchParams(params);
      newParams.delete("import");
      setParams(newParams, { replace: true });
    }
  }, [params, setParams, canImportPdf]);

  const load = useCallback(async () => {
    if (!company) return;
    try {
      const [data, s, bTx] = await Promise.all([
        fetchInvoices(company.id, filter, debounced),
        fetchInvoiceStats(company.id),
        fetchBankTransactions(company.id).catch(() => ({ transactions: [], unmatchedCount: 0 })),
      ]);
      setRows(
        data.map((i) => ({
          id: i.id,
          number: i.number,
          client_name: i.client_name,
          client_type: i.client_type,
          issue_date: i.issue_date,
          due_date: i.due_date,
          total_ttc: i.total_ttc,
          paid_amount: i.paid_amount,
          status: i.status,
          pa_status: i.pa_status,
          type: i.type,
        }))
      );
      setStats(s);
      setUnmatchedCount(bTx.unmatchedCount || 0);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
      setRows([]);
    }
  }, [company, filter, debounced, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleDelete() {
    if (!company || !deleteTarget) return;
    try {
      await deleteInvoice(company.id, deleteTarget.id);
      toast("Brouillon supprimé", "success");
      setDeleteTarget(null);
      void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
      setDeleteTarget(null);
    }
  }

  if (!company) return null;

  const today = new Date().toISOString().slice(0, 10);
  const isProfileIncomplete = !company.siret || !company.address;
  const showHistoryBanner = !dismissedHistory && company && company.previous_ca === 0;

  // Filter Sales vs Purchases
  const salesRows = (rows || []).filter((r) => !isPurchaseInvoice(r));
  const purchaseRows = (rows || []).filter((r) => isPurchaseInvoice(r));
  const activeRows = activeTab === "sales" ? salesRows : purchaseRows;

  // Custom tab stats
  const activeTotal = activeRows.reduce((acc, r) => acc + r.total_ttc, 0);
  const activePending = activeRows
    .filter((r) => r.status === "pending" || r.status === "partially_paid")
    .reduce((acc, r) => acc + Math.max(0, r.total_ttc - (r.paid_amount || 0)), 0);
  const activeLate = activeRows
    .filter((r) => r.type !== "credit_note" && (r.status === "pending" || r.status === "late" || r.status === "partially_paid") && r.due_date < today)
    .reduce((acc, r) => acc + Math.max(0, r.total_ttc - (r.paid_amount || 0)), 0);
  const activePaidMonth = activeRows
    .filter((r) => r.status === "paid")
    .reduce((acc, r) => acc + r.total_ttc, 0);

  return (
    <PageContainer
      title="Factures"
      subtitle="Vos factures et encaissements"
      actions={
        <div className="flex gap-2">
          <Button
            variant="outline"
            leftIcon={<Upload className="w-4 h-4" />}
            onClick={openPdfImport}
          >
            Importer des PDF
          </Button>
          <Button
            variant="primary"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => navigate("/invoices/new")}
          >
            Nouvelle facture
          </Button>
        </div>
      }
    >
      {/* Ventes vs Achats vs Rapprochement Bancaire Tabs */}
      <div className="border-b border-border mb-6 -mx-4 px-4 lg:mx-0 lg:px-0">
        <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => setActiveTab("sales")}
            className={cn(
              "px-4 py-3 text-xs font-bold transition-all border-b-2 -mb-px flex items-center gap-1.5 flex-shrink-0",
              activeTab === "sales"
                ? "border-primary text-primary dark:text-blue-300 dark:border-blue-400"
                : "border-transparent text-muted hover:text-text hover:border-border/30"
            )}
          >
            <span>Factures validées</span>
            <span className={cn(
              "text-xs px-1.5 py-0.5 rounded-full font-bold",
              activeTab === "sales"
                ? "bg-primary/10 text-primary dark:bg-blue-950/50 dark:text-blue-300"
                : "bg-surface-hover/80 text-muted"
            )}>
              {salesRows.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("purchases")}
            className={cn(
              "px-4 py-3 text-xs font-bold transition-all border-b-2 -mb-px flex items-center gap-1.5 flex-shrink-0",
              activeTab === "purchases"
                ? "border-primary text-primary dark:text-blue-300 dark:border-blue-400"
                : "border-transparent text-muted hover:text-text hover:border-border/30"
            )}
          >
            <span>Factures reçues</span>
            <span className={cn(
              "text-xs px-1.5 py-0.5 rounded-full font-bold",
              activeTab === "purchases"
                ? "bg-primary/10 text-primary dark:bg-blue-950/50 dark:text-blue-300"
                : "bg-surface-hover/80 text-muted"
            )}>
              {purchaseRows.length}
            </span>
            <span
              title={receptionMeta.label}
              className={cn(
                "text-[10px] px-2 py-0.5 rounded-full font-bold border",
                getFactPulseStatusBadgeClass(receptionStatus)
              )}
            >
              {receptionMeta.shortLabel}
            </span>
          </button>
          {/* Hide bank connection tab for now except for matthiasollivier123 */}
          {isMatthias && (
            <button
              type="button"
              onClick={() => setActiveTab("reconciliation")}
              className={cn(
                "px-4 py-3 text-xs font-bold transition-all border-b-2 -mb-px flex items-center gap-1.5 flex-shrink-0",
                activeTab === "reconciliation"
                  ? "border-primary text-primary"
                  : "border-transparent text-muted hover:text-text hover:border-border/30"
              )}
            >
              <span>💳 Rapprochement</span>
              {unmatchedCount > 0 && (
                <span className="text-xs px-1.5 py-0.5 rounded-full bg-amber-500 text-white font-black animate-pulse">
                  {unmatchedCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {isProfileIncomplete && (
        <div className="mb-6 p-4 rounded-xl border border-amber-500/20 bg-amber-500/5 text-amber-800 dark:text-amber-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <AlertTriangle className="w-5 h-5 flex-shrink-0 animate-pulse text-amber-500" />
            <div>
              <p className="font-semibold text-sm">Profil de l'entreprise incomplet</p>
              <p className="text-xs text-slate-700 dark:text-slate-300">
                Renseignez votre SIRET et votre adresse pour que vos factures comportent toutes les mentions obligatoires.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/onboarding?mode=complete")}
            className="w-full sm:w-auto text-xs whitespace-nowrap bg-surface text-text border border-border px-3.5 min-h-[40px] rounded-pill font-semibold hover:bg-surface-hover transition-colors flex items-center justify-center"
          >
            Compléter mon profil
          </button>
        </div>
      )}

      {showHistoryBanner && (
        <div className="mb-6 rounded-xl border border-blue-500/20 bg-blue-500/5 text-blue-950 dark:text-blue-200">
          {/* Mobile compact 1-line bar */}
          <div className="flex sm:hidden items-center justify-between p-3 gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Receipt className="w-4 h-4 flex-shrink-0 text-blue-500" />
              <span className="font-semibold text-xs truncate text-blue-950 dark:text-blue-200">Rattraper historique {new Date().getFullYear()}</span>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={() => setHistoryExpanded((v) => !v)}
                className="text-xs font-semibold text-primary px-2.5 min-h-[40px] flex items-center justify-center"
              >
                {historyExpanded ? "Réduire" : "Déplier"}
              </button>
              <button
                type="button"
                onClick={handleDismissHistory}
                className="text-xs text-muted hover:text-text px-2 min-h-[40px] flex items-center justify-center"
                title="Masquer l'invitation"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Desktop full bar & mobile expanded content */}
          <div className={cn("p-4 sm:flex items-start sm:items-center justify-between gap-4 border-t sm:border-t-0 border-blue-500/10", !historyExpanded && "hidden sm:flex")}>
            <div className="flex items-center space-x-3 mb-3 sm:mb-0">
              <Receipt className="w-5 h-5 flex-shrink-0 text-blue-500 hidden sm:block" />
              <div>
                <p className="font-semibold text-sm text-blue-950 dark:text-blue-200">Rattraper votre historique {new Date().getFullYear()}</p>
                <p className="text-xs opacity-90 text-muted">
                  Renseignez votre chiffre d'affaires antérieur ou importez vos anciennes factures pour suivre précisément vos plafonds de TVA.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => navigate("/settings?focus=company")}
                className="flex-1 sm:flex-none text-xs whitespace-nowrap bg-surface text-text border border-border px-3.5 min-h-[40px] rounded-pill font-semibold hover:bg-surface-hover transition-colors flex items-center justify-center"
              >
                Saisir mon CA
              </button>
              <button
                type="button"
                onClick={openPdfImport}
                className="flex-1 sm:flex-none text-xs whitespace-nowrap bg-primary text-white px-3.5 min-h-[40px] rounded-pill font-semibold hover:bg-primary-hover transition-colors animate-pulse flex items-center justify-center"
              >
                Importer des PDF
              </button>
              <button
                type="button"
                onClick={handleDismissHistory}
                className="text-xs text-muted hover:text-text px-2.5 min-h-[40px] font-medium transition-colors flex items-center justify-center"
                title="Masquer l'invitation"
              >
                Masquer
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === "purchases" && (
        <div className="mb-5 p-3.5 rounded-xl border border-border bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`px-2 py-0.5 rounded-full font-bold border text-[11px] ${getFactPulseStatusBadgeClass(receptionStatus)}`}>
              {receptionMeta.label}
            </span>
            <span className="text-muted">
              Réception automatique via notre partenaire FactPulse et votre plateforme agréée.
            </span>
          </div>
          <Link
            to="/settings?tab=compliance"
            className="text-primary font-bold hover:underline whitespace-nowrap"
          >
            {receptionStatus === "directory_active"
              ? "Gérer la réception"
              : "Configurer la réception électronique"}
          </Link>
        </div>
      )}

      {activeTab === "reconciliation" ? (
        <BankSyncSection />
      ) : (
        <>
          {/* Stat Cards tailored to activeTab */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              variant="compact"
              label={activeTab === "sales" ? "Total facturé (année)" : "Total achats (année)"}
              value={activeTotal}
            />
            <StatCard
              variant="compact"
              label={activeTab === "sales" ? "En attente" : "À régler (fournisseurs)"}
              value={activePending}
            />
            <StatCard
              variant="compact"
              label="En retard"
              value={activeLate}
            />
            <StatCard
              variant="compact"
              label={activeTab === "sales" ? "Encaissé ce mois" : "Réglé ce mois"}
              value={activePaidMonth}
            />
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mt-6 mb-6">
            <div className="order-2 lg:order-1 overflow-x-auto lg:overflow-visible -mx-4 px-4 lg:mx-0 lg:px-0 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
              <FilterPills options={FILTERS} value={filter} onChange={setFilter} className="flex-nowrap lg:flex-wrap" />
            </div>
            <div className="order-1 lg:order-2 w-full lg:w-64 lg:flex-shrink-0">
              <SearchInput value={search} onChange={setSearch} placeholder="Rechercher une facture…" />
            </div>
          </div>
          {rows === null ? (
            <div className="flex flex-col gap-2 mt-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} height="3rem" />
              ))}
            </div>
          ) : activeRows.length === 0 ? (
            <EmptyState
              icon={<Receipt className="w-8 h-8" />}
              title={activeTab === "sales" ? "Aucune facture client" : "Aucune facture fournisseur reçue"}
              description={
                activeTab === "sales"
                  ? "Créez votre première facture pour facturer vos clients."
                  : "Les factures d'achats reçues par voie électronique apparaîtront ici."
              }
              ctaLabel={activeTab === "sales" ? "Créer une facture" : undefined}
              onCta={activeTab === "sales" ? () => navigate("/invoices/new") : undefined}
            />
          ) : (
            <>
              {/* Desktop table ≥1024px */}
              <div className="hidden lg:block border border-border rounded-card overflow-hidden mt-4">
                <table className="w-full text-sm table-fixed">
                  <colgroup>
                    <col />
                    <col className="w-[110px]" />
                    <col className="w-[100px]" />
                    <col className="w-[100px]" />
                    <col className="w-[110px]" />
                    <col className="w-[120px]" />
                    <col className="w-[90px]" />
                  </colgroup>
                  <thead className="bg-surface-hover text-muted text-xs uppercase">
                    <tr>
                      <th className="text-left p-3 font-semibold">{activeTab === "sales" ? "Client" : "Fournisseur"}</th>
                      <th className="text-left p-3 font-semibold whitespace-nowrap">Numéro</th>
                      <th className="text-left p-3 font-semibold whitespace-nowrap">{activeTab === "sales" ? "Validée le" : "Reçue le"}</th>
                      <th className="text-left p-3 font-semibold whitespace-nowrap">Échéance</th>
                      <th className="text-right p-3 font-semibold whitespace-nowrap">Montant</th>
                      <th className="text-left p-3 font-semibold">Statut</th>
                      <th className="text-right p-3 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeRows.map((r) => {
                      const isLate =
                        r.type !== "credit_note" &&
                        (r.status === "pending" || r.status === "late" || r.status === "partially_paid") &&
                        r.due_date < today;
                      return (
                        <tr
                          key={r.id}
                          className="border-t border-border hover:bg-surface-hover transition-colors group cursor-pointer"
                          onClick={() => navigate(`/invoices/${r.id}`)}
                        >
                          <td
                            className="p-3 font-semibold text-text cursor-pointer truncate max-w-0"
                            onClick={() => navigate(`/invoices/${r.id}`)}
                            title={r.client_name}
                          >
                            {r.client_name}
                          </td>
                          <td className="p-3 text-text cursor-pointer whitespace-nowrap">
                            {r.number.startsWith("DRAFT-") ? "Brouillon" : r.number}
                          </td>
                          <td className="p-3 text-muted whitespace-nowrap">{formatDateShort(r.issue_date)}</td>
                          <td className={cn("p-3 whitespace-nowrap", isLate ? "text-danger font-bold" : "text-muted")}>
                            {formatDateShort(r.due_date)}
                          </td>
                          <td className="p-3 text-right whitespace-nowrap">
                            {activeTab === "purchases" ? (
                              <span className="font-bold text-violet-700 dark:text-violet-300">
                                - {formatAmount(r.total_ttc)}
                              </span>
                            ) : (
                              <Amount value={r.total_ttc} size="sm" className={r.type === "credit_note" ? "text-danger" : undefined} />
                            )}
                          </td>
                          <td className="p-3">
                            <div className="inline-flex items-center gap-1.5 whitespace-nowrap flex-shrink-0">
                              {isPurchaseInvoice(r) && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-pill text-xs font-extrabold bg-violet-500/15 text-violet-800 dark:text-violet-300 border border-violet-500/30">
                                  {r.source_format ? `Reçue · ${r.source_format}` : "Achat électronique"}
                                </span>
                              )}
                              <StatusBadge status={r.status} type={r.type} />
                            </div>
                          </td>
                          <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end space-x-1">
                              <button
                                type="button"
                                onClick={() => navigate(`/invoices/${r.id}`)}
                                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 rounded-lg text-muted hover:text-text hover:bg-surface-hover transition-colors"
                                title="Voir la facture"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {r.status === "draft" && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(r)}
                                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 rounded-lg text-muted hover:text-danger hover:bg-surface-hover transition-colors"
                                  title="Supprimer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile View <1024px */}
              <div className="flex flex-col gap-3 lg:hidden mt-4 pb-28">
                {activeRows.map((r) => {
                  const isLate =
                    r.type !== "credit_note" &&
                    (r.status === "pending" || r.status === "late" || r.status === "partially_paid") &&
                    r.due_date < today;
                  return (
                    <div
                      key={r.id}
                      onClick={() => navigate(`/invoices/${r.id}`)}
                      className="p-4 rounded-card border border-border bg-surface card-shadow space-y-3 cursor-pointer active:scale-[0.99] transition-all"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center space-x-2">
                            <span className="font-mono font-bold text-sm text-text">
                              {r.number}
                            </span>
                            {isPurchaseInvoice(r) && (
                              <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-violet-500/10 text-violet-800 dark:text-violet-300 border border-violet-500/20">
                                {r.source_format ? `Reçue · ${r.source_format}` : "Achat électronique"}
                              </span>
                            )}
                          </div>
                          <p className="font-semibold text-xs text-text mt-0.5">
                            {r.client_name}
                          </p>
                        </div>
                        <StatusBadge status={r.status} type={r.type} />
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs">
                        <span className={cn("block", isLate ? "text-danger font-bold" : "text-muted")}>
                          Échéance : {formatDateShort(r.due_date)}
                        </span>
                        <div>
                          {activeTab === "purchases" ? (
                            <span className="font-bold text-violet-700 dark:text-violet-300">
                              - {formatAmount(r.total_ttc)}
                            </span>
                          ) : (
                            <Amount value={r.total_ttc} size="sm" className={r.type === "credit_note" ? "text-danger" : undefined} />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Supprimer ce brouillon ?"
        message={`Cette action est définitive. ${deleteTarget ? `Client : ${deleteTarget.client_name}. Montant : ${formatAmount(deleteTarget.total_ttc)}.` : ""}`}
        confirmLabel="Supprimer"
        danger
      />

      <ImportInvoiceModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onSuccess={load}
      />

      <UpgradeModal
        open={importUpgradeOpen}
        onClose={() => setImportUpgradeOpen(false)}
        feature="pdfImport"
      />

      {/* Mobile Floating Action Button */}
      <FloatingActionButton label="Facture" to="/invoices/new" />
    </PageContainer>
  );
}