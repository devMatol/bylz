import { maskSensitiveText } from "./errorMasking.ts";

export type ErrorSeverity = "info" | "warning" | "error" | "critical";
export type ErrorStatus = "new" | "acknowledged" | "resolved";
export type ErrorPeriodFilter = "24h" | "7d" | "30d" | "all";
export type ErrorStatusFilter = "non_resolved" | "all" | "new" | "acknowledged" | "resolved";

export interface AdminErrorEntry {
  id: string;
  source: string;
  severity: ErrorSeverity;
  message: string;
  details: Record<string, unknown>;
  company_id: string | null;
  company_name: string | null;
  user_id: string | null;
  function_name: string | null;
  route: string | null;
  fingerprint: string;
  occurrences: number;
  created_at: string;
  last_seen_at: string;
  status: ErrorStatus;
  resolved_by: string | null;
  resolved_at: string | null;
  invoice_id: string | null;
  invoice_number: string | null;
  batch_id: string | null;
  is_legacy: boolean;
}

export interface InboundBatchSummary {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  triggered_by: string | null;
  companies_processed: number | null;
  invoices_fetched: number | null;
  invoices_created: number | null;
  invoices_skipped_duplicate: number | null;
  errors_count: number;
  errors: unknown[];
}

export interface AdminErrorsSummary24h {
  unresolved_count: number;
  total_24h: number;
  critical_24h: number;
  by_source_24h: Record<string, number>;
  latest_inbound_batch: InboundBatchSummary | null;
}

export const ERROR_SOURCE_LABELS: Record<string, string> = {
  edge_function: "Edge Function",
  browser: "Navigateur",
  factpulse_inbound: "FactPulse Réception",
  factpulse_submission: "FactPulse Soumission",
  factpulse_webhook: "Webhook PA",
  email: "E-mails",
  reminder: "Relances",
  stripe: "Stripe",
  cron: "pg_cron",
  http_response: "pg_net HTTP",
};

export const SEVERITY_LABELS: Record<ErrorSeverity, string> = {
  critical: "Critique",
  error: "Erreur",
  warning: "Avertissement",
  info: "Info",
};

export const STATUS_LABELS: Record<ErrorStatus, string> = {
  new: "Nouvelle",
  acknowledged: "Prise en compte",
  resolved: "Résolue",
};

export function getSourceLabel(source: string): string {
  return ERROR_SOURCE_LABELS[source] || source;
}

export function filterAdminErrors(
  rows: AdminErrorEntry[],
  filters: {
    source: string;
    severity: string;
    status: ErrorStatusFilter;
    period: ErrorPeriodFilter;
    companyId: string;
    search: string;
  },
  nowMs = Date.now(),
): AdminErrorEntry[] {
  const periodCutoffMs =
    filters.period === "24h"
      ? nowMs - 24 * 60 * 60 * 1000
      : filters.period === "7d"
        ? nowMs - 7 * 24 * 60 * 60 * 1000
        : filters.period === "30d"
          ? nowMs - 30 * 24 * 60 * 60 * 1000
          : null;

  const query = filters.search.trim().toLowerCase();

  return rows.filter((row) => {
    if (filters.source !== "all" && row.source !== filters.source) return false;
    if (filters.severity !== "all" && row.severity !== filters.severity) return false;

    if (filters.status === "non_resolved") {
      if (row.status === "resolved") return false;
    } else if (filters.status !== "all" && row.status !== filters.status) {
      return false;
    }

    if (filters.companyId !== "all" && row.company_id !== filters.companyId) {
      return false;
    }

    if (periodCutoffMs !== null) {
      const seenMs = new Date(row.last_seen_at).getTime();
      if (!Number.isFinite(seenMs) || seenMs < periodCutoffMs) return false;
    }

    if (query) {
      const haystack = [
        row.message,
        row.source,
        getSourceLabel(row.source),
        row.function_name || "",
        row.route || "",
        row.company_name || "",
        row.invoice_number || "",
        row.fingerprint,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });
}

function escapeCsvCell(value: unknown): string {
  const str = maskSensitiveText(value == null ? "" : String(value));
  if (/[;"\r\n,]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildAdminErrorsCsv(rows: AdminErrorEntry[]): string {
  const headers = [
    "Dernière vue",
    "Première vue",
    "Sévérité",
    "Statut",
    "Source",
    "Fonction / Route",
    "Entreprise",
    "Facture",
    "Occurrences",
    "Message",
    "Empreinte",
  ];

  const lines = [headers.map(escapeCsvCell).join(";")];
  for (const row of rows) {
    lines.push(
      [
        row.last_seen_at,
        row.created_at,
        SEVERITY_LABELS[row.severity] || row.severity,
        STATUS_LABELS[row.status] || row.status,
        getSourceLabel(row.source),
        row.function_name || row.route || "",
        row.company_name || "",
        row.invoice_number || "",
        row.occurrences,
        row.message,
        row.fingerprint,
      ]
        .map(escapeCsvCell)
        .join(";"),
    );
  }

  return "\uFEFF" + lines.join("\r\n");
}
