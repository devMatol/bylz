import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Search,
  ServerCrash,
  X,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import {
  buildAdminErrorsCsv,
  ERROR_SOURCE_LABELS,
  filterAdminErrors,
  getSourceLabel,
  SEVERITY_LABELS,
  STATUS_LABELS,
  type AdminErrorEntry,
  type AdminErrorsSummary24h,
  type ErrorPeriodFilter,
  type ErrorSeverity,
  type ErrorStatus,
  type ErrorStatusFilter,
} from "../../lib/adminErrors";
import { useToast } from "../../components/ui/Toast";

function formatDateTimeFr(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SeverityBadge({ severity }: { severity: ErrorSeverity }) {
  const classes =
    severity === "critical"
      ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
      : severity === "error"
        ? "bg-red-500/15 text-red-300 border-red-500/30"
        : severity === "warning"
          ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
          : "bg-sky-500/15 text-sky-300 border-sky-500/30";

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold border ${classes}`}>
      {SEVERITY_LABELS[severity] || severity}
    </span>
  );
}

function StatusBadge({ status }: { status: ErrorStatus }) {
  const classes =
    status === "resolved"
      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
      : status === "acknowledged"
        ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
        : "bg-rose-500/15 text-rose-300 border-rose-500/30";

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${classes}`}>
      {STATUS_LABELS[status] || status}
    </span>
  );
}

export function AdminErrorsPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<AdminErrorEntry[]>([]);
  const [summary, setSummary] = useState<AdminErrorsSummary24h | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [updatingFp, setUpdatingFp] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<AdminErrorEntry | null>(null);

  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [severityFilter, setSeverityFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<ErrorStatusFilter>("non_resolved");
  const [periodFilter, setPeriodFilter] = useState<ErrorPeriodFilter>("30d");
  const [companyFilter, setCompanyFilter] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState<string>("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [feedRes, summaryRes] = await Promise.all([
        supabase
          .from("admin_errors_view")
          .select("*")
          .order("last_seen_at", { ascending: false })
          .limit(500),
        supabase.rpc("get_admin_errors_summary_24h"),
      ]);

      if (feedRes.error) {
        throw feedRes.error;
      }

      const loadedRows = (feedRes.data || []) as AdminErrorEntry[];
      setRows(loadedRows);

      if (!summaryRes.error && summaryRes.data) {
        setSummary(summaryRes.data as AdminErrorsSummary24h);
      }

      setSelectedEntry((prev) => {
        if (!prev) return null;
        return loadedRows.find((r) => r.fingerprint === prev.fingerprint) || prev;
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Impossible de charger le journal des erreurs";
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selectedEntry) {
        setSelectedEntry(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedEntry]);

  const companyOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of rows) {
      if (row.company_id) {
        map.set(row.company_id, row.company_name || row.company_id);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, [rows]);

  const filteredRows = useMemo(
    () =>
      filterAdminErrors(rows, {
        source: sourceFilter,
        severity: severityFilter,
        status: statusFilter,
        period: periodFilter,
        companyId: companyFilter,
        search: searchTerm,
      }),
    [rows, sourceFilter, severityFilter, statusFilter, periodFilter, companyFilter, searchTerm],
  );

  const handleStatusChange = async (entry: AdminErrorEntry, nextStatus: ErrorStatus) => {
    setUpdatingFp(entry.fingerprint);
    try {
      const { data, error } = await supabase.rpc("update_admin_error_status", {
        p_fingerprint: entry.fingerprint,
        p_status: nextStatus,
        p_message: entry.message,
      });

      if (error) throw error;

      const resolvedAt = (data as { resolved_at?: string | null } | null)?.resolved_at ?? null;
      const resolvedBy = (data as { resolved_by?: string | null } | null)?.resolved_by ?? null;

      setRows((prev) =>
        prev.map((item) =>
          item.fingerprint === entry.fingerprint
            ? { ...item, status: nextStatus, resolved_at: resolvedAt, resolved_by: resolvedBy }
            : item,
        ),
      );
      setSelectedEntry((prev) =>
        prev && prev.fingerprint === entry.fingerprint
          ? { ...prev, status: nextStatus, resolved_at: resolvedAt, resolved_by: resolvedBy }
          : prev,
      );

      // Rafraîchit le compteur du badge dans la barre latérale
      const { data: refreshedSummary } = await supabase.rpc("get_admin_errors_summary_24h");
      if (refreshedSummary) {
        setSummary(refreshedSummary as AdminErrorsSummary24h);
      }
      window.dispatchEvent(new Event("bylz:admin-errors-updated"));

      toast(
        nextStatus === "resolved"
          ? "Erreur marquée comme résolue."
          : nextStatus === "acknowledged"
            ? "Erreur marquée comme prise en compte."
            : "Erreur rouverte.",
        "success",
      );
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Impossible de mettre à jour le statut.",
        "danger",
      );
    } finally {
      setUpdatingFp(null);
    }
  };

  const handleExportCsv = () => {
    const csv = buildAdminErrorsCsv(filteredRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `bylz-erreurs-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const sourceBreakdown = useMemo(() => {
    const counts = summary?.by_source_24h || {};
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [summary]);

  const latestBatch = summary?.latest_inbound_batch || null;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
            <AlertTriangle className="w-6 h-6 text-rose-400" />
            Erreurs & Supervision
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Journal centralisé des incidents serveur, FactPulse, paiements, e-mails, tâches cron et navigateur. Les jetons et IBAN sont masqués.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredRows.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Download className="w-4 h-4" />
            Exporter CSV ({filteredRows.length})
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Actualiser
          </button>
        </div>
      </div>

      {/* Résumé décisionnel (24h + dernier batch FactPulse) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-card p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                File de triage
              </div>
              <div className="flex items-baseline gap-3 mt-1">
                <span className="text-3xl font-extrabold text-white">
                  {summary ? summary.unresolved_count : loading ? "..." : 0}
                </span>
                <span className="text-xs text-slate-400">
                  nouvelle(s) à traiter
                </span>
              </div>
            </div>

            <div className="flex items-center gap-6 text-right">
              <div>
                <div className="text-[11px] text-slate-400">24 dernières heures</div>
                <div className="text-lg font-bold text-slate-100">
                  {summary ? summary.total_24h : loading ? "..." : 0}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Critiques (24h)</div>
                <div className={`text-lg font-bold ${(summary?.critical_24h || 0) > 0 ? "text-rose-400" : "text-emerald-400"}`}>
                  {summary ? summary.critical_24h : loading ? "..." : 0}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-400 mr-1">Activité 24h par source :</span>
            {sourceBreakdown.length === 0 ? (
              <span className="text-xs text-slate-400">Aucun incident enregistré sur les dernières 24h.</span>
            ) : (
              sourceBreakdown.map(([src, count]) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => {
                    setSourceFilter(src);
                    setPeriodFilter("24h");
                    setStatusFilter("all");
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-950 border border-slate-700 hover:border-rose-500/60 text-xs text-slate-200 transition-colors"
                >
                  <span>{getSourceLabel(src)}</span>
                  <span className="font-bold text-rose-400">{count}</span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Statut dernier batch FactPulse réception */}
        <div className="bg-slate-900 border border-slate-800 rounded-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Dernier batch FactPulse réception
            </span>
            {latestBatch ? (
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                  latestBatch.status === "success"
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                    : "bg-rose-500/15 text-rose-300 border-rose-500/30"
                }`}
              >
                {latestBatch.status === "success" ? "Succès" : latestBatch.status}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded text-[11px] bg-slate-800 text-slate-400">
                Aucun batch
              </span>
            )}
          </div>

          {latestBatch ? (
            <div className="space-y-1.5 text-xs text-slate-300">
              <div className="text-slate-400">
                Exécuté le {formatDateTimeFr(latestBatch.started_at)}
                {latestBatch.triggered_by ? ` (${latestBatch.triggered_by})` : ""}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
                <span>Sociétés : <strong className="text-white">{latestBatch.companies_processed ?? 0}</strong></span>
                <span>Lues : <strong className="text-white">{latestBatch.invoices_fetched ?? 0}</strong></span>
                <span>Créées : <strong className="text-white">{latestBatch.invoices_created ?? 0}</strong></span>
                <span>Erreurs : <strong className={latestBatch.errors_count > 0 ? "text-rose-400" : "text-emerald-400"}>{latestBatch.errors_count}</strong></span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Aucune exécution enregistrée dans le journal des batchs entrants.
            </p>
          )}
        </div>
      </div>

      {/* Filtres */}
      <div className="bg-slate-900 border border-slate-800 rounded-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Rechercher message, fonction, entreprise..."
            aria-label="Rechercher dans les erreurs"
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-500"
          />
        </div>

        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          aria-label="Filtrer par source"
          className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-rose-500"
        >
          <option value="all">Toutes les sources</option>
          {Object.entries(ERROR_SOURCE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>

        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          aria-label="Filtrer par sévérité"
          className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-rose-500"
        >
          <option value="all">Toutes sévérités</option>
          <option value="critical">Critique</option>
          <option value="error">Erreur</option>
          <option value="warning">Avertissement</option>
          <option value="info">Info</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ErrorStatusFilter)}
          aria-label="Filtrer par statut"
          className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-rose-500"
        >
          <option value="non_resolved">Non résolues</option>
          <option value="new">Nouvelles uniquement</option>
          <option value="acknowledged">Prises en compte</option>
          <option value="resolved">Résolues</option>
          <option value="all">Tous les statuts</option>
        </select>

        <select
          value={periodFilter}
          onChange={(e) => setPeriodFilter(e.target.value as ErrorPeriodFilter)}
          aria-label="Filtrer par période"
          className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-rose-500"
        >
          <option value="24h">24 dernières heures</option>
          <option value="7d">7 derniers jours</option>
          <option value="30d">30 derniers jours</option>
          <option value="all">Tout l'historique</option>
        </select>

        {companyOptions.length > 0 && (
          <select
            value={companyFilter}
            onChange={(e) => setCompanyFilter(e.target.value)}
            aria-label="Filtrer par entreprise"
            className="sm:col-span-2 lg:col-span-2 px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-rose-500"
          >
            <option value="all">Toutes les entreprises</option>
            {companyOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Tableau ou états */}
      {loadError ? (
        <div className="bg-rose-950/30 border border-rose-500/40 rounded-card p-6 text-sm text-rose-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <ServerCrash className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Impossible de charger les erreurs</div>
              <div className="text-xs text-rose-300/80 mt-1">
                {loadError}. Vérifiez que la migration du lot 19 a bien été appliquée et que votre compte possède les droits administrateur.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 flex-shrink-0"
          >
            Réessayer
          </button>
        </div>
      ) : loading && rows.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-card p-10 text-center text-xs text-slate-400">
          Chargement du journal centralisé des erreurs...
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-card p-10 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
          <div className="text-sm font-bold text-white">Aucune erreur pour ces filtres</div>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Aucun incident ne correspond aux critères sélectionnés. Élargissez la période ou passez le statut sur « Tous les statuts » pour consulter l'historique résolu.
          </p>
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400 bg-slate-950/60">
                  <th className="py-3 px-4">Sévérité & Statut</th>
                  <th className="py-3 px-4">Source / Origine</th>
                  <th className="py-3 px-4">Message</th>
                  <th className="py-3 px-4">Entreprise / Contexte</th>
                  <th className="py-3 px-4">Dernière vue</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs">
                {filteredRows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedEntry(row)}
                    className="hover:bg-slate-800/40 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 align-top whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <SeverityBadge severity={row.severity} />
                        <StatusBadge status={row.status} />
                      </div>
                    </td>
                    <td className="py-3 px-4 align-top">
                      <div className="font-semibold text-slate-200">
                        {getSourceLabel(row.source)}
                      </div>
                      {(row.function_name || row.route) && (
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5 truncate max-w-[180px]">
                          {row.function_name || row.route}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top max-w-md">
                      <div className="text-slate-100 font-medium line-clamp-2 break-words">
                        {row.message}
                      </div>
                      {row.occurrences > 1 && (
                        <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-bold">
                          {row.occurrences} occurrences
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top">
                      {row.company_name ? (
                        <div className="text-slate-200 font-medium">{row.company_name}</div>
                      ) : (
                        <span className="text-slate-400">Plateforme</span>
                      )}
                      {row.invoice_number && (
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Facture {row.invoice_number}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 align-top whitespace-nowrap text-slate-400">
                      <div>{formatDateTimeFr(row.last_seen_at)}</div>
                      {row.created_at !== row.last_seen_at && (
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          1ère : {formatDateTimeFr(row.created_at)}
                        </div>
                      )}
                    </td>
                    <td
                      className="py-3 px-4 align-top text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        {row.status === "new" && (
                          <button
                            type="button"
                            disabled={updatingFp === row.fingerprint}
                            onClick={() => void handleStatusChange(row, "acknowledged")}
                            className="px-2.5 py-1 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 text-[11px] font-semibold disabled:opacity-50"
                          >
                            Pris en compte
                          </button>
                        )}
                        {row.status !== "resolved" ? (
                          <button
                            type="button"
                            disabled={updatingFp === row.fingerprint}
                            onClick={() => void handleStatusChange(row, "resolved")}
                            className="px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 text-[11px] font-semibold disabled:opacity-50"
                          >
                            Résolu
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={updatingFp === row.fingerprint}
                            onClick={() => void handleStatusChange(row, "new")}
                            className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-[11px] font-semibold disabled:opacity-50"
                          >
                            Rouvrir
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tiroir latéral de détail */}
      {selectedEntry && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/60"
          role="dialog"
          aria-modal="true"
          aria-label="Détail de l'incident"
          onClick={() => setSelectedEntry(null)}
        >
          <div
            className="w-full max-w-xl bg-slate-950 border-l border-slate-800 h-full overflow-y-auto p-6 space-y-5 text-xs text-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={selectedEntry.severity} />
                  <StatusBadge status={selectedEntry.status} />
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 font-semibold">
                    {getSourceLabel(selectedEntry.source)}
                  </span>
                </div>
                <h2 className="text-base font-bold text-white break-words">
                  {selectedEntry.message}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                aria-label="Fermer le détail"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Actions de triage */}
            <div className="flex flex-wrap items-center gap-2">
              {selectedEntry.status !== "acknowledged" && (
                <button
                  type="button"
                  disabled={updatingFp === selectedEntry.fingerprint}
                  onClick={() => void handleStatusChange(selectedEntry, "acknowledged")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-200 hover:bg-amber-500/30 font-semibold disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  Pris en compte
                </button>
              )}
              {selectedEntry.status !== "resolved" && (
                <button
                  type="button"
                  disabled={updatingFp === selectedEntry.fingerprint}
                  onClick={() => void handleStatusChange(selectedEntry, "resolved")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 text-white hover:bg-emerald-600 font-semibold disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Résolu
                </button>
              )}
              {selectedEntry.status !== "new" && (
                <button
                  type="button"
                  disabled={updatingFp === selectedEntry.fingerprint}
                  onClick={() => void handleStatusChange(selectedEntry, "new")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white font-semibold disabled:opacity-50"
                >
                  <RotateCcw className="w-4 h-4" />
                  Rouvrir
                </button>
              )}
            </div>

            {/* Métadonnées & Liens directs */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-slate-400">Occurrences</div>
                  <div className="font-bold text-white mt-0.5">{selectedEntry.occurrences}</div>
                </div>
                <div>
                  <div className="text-slate-400">Dernière vue</div>
                  <div className="font-semibold text-white mt-0.5">{formatDateTimeFr(selectedEntry.last_seen_at)}</div>
                </div>
                <div>
                  <div className="text-slate-400">Première vue</div>
                  <div className="text-slate-200 mt-0.5">{formatDateTimeFr(selectedEntry.created_at)}</div>
                </div>
                <div>
                  <div className="text-slate-400">Fonction / Route</div>
                  <div className="font-mono text-slate-200 mt-0.5 break-all">
                    {selectedEntry.function_name || selectedEntry.route || "Non renseigné"}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-800 space-y-2">
                <div>
                  <span className="text-slate-400">Empreinte : </span>
                  <span className="font-mono text-[11px] text-slate-300 break-all">{selectedEntry.fingerprint}</span>
                </div>

                {selectedEntry.user_id && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-slate-400">
                      Compte concerné : <strong className="text-white">{selectedEntry.company_name || selectedEntry.user_id}</strong>
                    </span>
                    <Link
                      to={`/admin/users/${selectedEntry.user_id}`}
                      onClick={() => setSelectedEntry(null)}
                      className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 font-semibold"
                    >
                      Ouvrir la fiche client
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                )}

                {selectedEntry.invoice_id && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-slate-400">
                      Facture : <strong className="text-white">{selectedEntry.invoice_number || selectedEntry.invoice_id}</strong>
                    </span>
                    <Link
                      to={`/invoices/${selectedEntry.invoice_id}`}
                      onClick={() => setSelectedEntry(null)}
                      className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 font-semibold"
                    >
                      Voir la facture
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                )}

                {selectedEntry.batch_id && (
                  <div className="text-slate-400 pt-1">
                    Batch FactPulse : <span className="font-mono text-slate-200">{selectedEntry.batch_id}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Payload JSON masqué */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Détails techniques (secrets masqués)
              </div>
              <pre className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-[11px] text-slate-200 overflow-x-auto max-h-96 whitespace-pre-wrap break-words font-mono">
                {JSON.stringify(selectedEntry.details || {}, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
