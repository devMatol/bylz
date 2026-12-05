import type { Company, FactPulseConnectionStatus } from "../types/database";

export function normalizeFactPulseStatus(
  status?: string | null,
  hasClientUid?: boolean
): FactPulseConnectionStatus {
  if (
    status === "not_started" ||
    status === "client_created" ||
    status === "pa_connected" ||
    status === "directory_active" ||
    status === "error"
  ) {
    return status;
  }
  return hasClientUid ? "client_created" : "not_started";
}

export const FACTPULSE_STATUS_META: Record<
  FactPulseConnectionStatus,
  {
    label: string;
    shortLabel: string;
    badgeTone: "neutral" | "info" | "warning" | "success" | "danger";
  }
> = {
  not_started: {
    label: "Non configuré",
    shortLabel: "À configurer",
    badgeTone: "neutral",
  },
  client_created: {
    label: "Espace créé (PA à connecter)",
    shortLabel: "PA à connecter",
    badgeTone: "warning",
  },
  pa_connected: {
    label: "Plateforme connectée",
    shortLabel: "PA connectée",
    badgeTone: "info",
  },
  directory_active: {
    label: "Réception active (annuaire OK)",
    shortLabel: "Réception active",
    badgeTone: "success",
  },
  error: {
    label: "Erreur de raccordement",
    shortLabel: "Erreur",
    badgeTone: "danger",
  },
};

export function getFactPulseStepStates(company: {
  factpulse_client_uid?: string | null;
  factpulse_connection_status?: string | null;
  factpulse_last_inbound_sync_at?: string | null;
} | null | undefined) {
  const status = normalizeFactPulseStatus(
    company?.factpulse_connection_status,
    Boolean(company?.factpulse_client_uid || company?.factpulse_last_inbound_sync_at)
  );
  const step1Done =
    Boolean(company?.factpulse_client_uid) ||
    status === "client_created" ||
    status === "pa_connected" ||
    status === "directory_active";
  const step2Done = status === "pa_connected" || status === "directory_active";
  const step3Done = status === "directory_active";

  return {
    status,
    step1Done,
    step2Done,
    step3Done,
  };
}

export function getFactPulseStatusBadgeClass(status: FactPulseConnectionStatus): string {
  const tone = FACTPULSE_STATUS_META[status].badgeTone;
  if (tone === "success") {
    return "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700";
  }
  if (tone === "info") {
    return "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-700";
  }
  if (tone === "warning") {
    return "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700";
  }
  if (tone === "danger") {
    return "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-700";
  }
  return "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700";
}

export function formatPlatformLabel(platform?: string | null): string {
  if (!platform) return "Non définie";
  if (platform === "superpdp") return "SuperPDP";
  if (platform === "custom_pdp") return "Plateforme agréée dédiée";
  return platform;
}

export function matchCompanyByUserMap(
  companies: Pick<
    Company,
    | "id"
    | "user_id"
    | "legal_name"
    | "commercial_name"
    | "siren"
    | "factpulse_client_uid"
    | "factpulse_connection_status"
    | "factpulse_platform"
    | "factpulse_last_checked_at"
    | "factpulse_last_inbound_sync_at"
  >[]
): Map<string, (typeof companies)[number]> {
  const map = new Map<string, (typeof companies)[number]>();
  for (const c of companies) {
    if (!map.has(c.user_id)) {
      map.set(c.user_id, c);
    }
  }
  return map;
}
