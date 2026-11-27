import type { ClientType, ItemNature } from "../types/database";

export interface GuestInvoiceLine {
  description: string;
  quantity: number;
  unitPrice: number;
  nature: ItemNature;
}

export interface GuestInvoiceDraft {
  clientName: string;
  clientEmail: string;
  clientType: ClientType;
  clientSiren?: string;
  lines: GuestInvoiceLine[];
  issueDate: string;
  dueDate: string;
  paymentTerms: string;
  note: string;
  updated_at?: number;
}

export const DEMO_PRELOADED_CLIENT = {
  name: "Acme Studio SARL",
  email: "comptabilite@acme.fr",
  type: "b2b" as ClientType,
  siren: "803245912",
};

export const DEMO_PRELOADED_LINES: GuestInvoiceLine[] = [
  {
    description: "Création de site vitrine responsive",
    quantity: 1,
    unitPrice: 1200,
    nature: "service",
  },
  {
    description: "Maintenance et support mensuel",
    quantity: 1,
    unitPrice: 350,
    nature: "service",
  },
];

export const LOCAL_STORAGE_KEY = "bylz-guest-draft";
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function computeDueDate(baseDate: string, terms: string): string {
  const d = new Date(baseDate);
  if (isNaN(d.getTime())) return baseDate;
  const days = terms === "reception" ? 0 : (terms === "45d" ? 45 : (terms === "60d" ? 60 : 30));
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isDraftExpired(updatedAt: unknown, now = Date.now()): boolean {
  if (typeof updatedAt !== "number" || isNaN(updatedAt)) return true;
  return now - updatedAt > SEVEN_DAYS_MS;
}

export function defaultGuestDraft(now = new Date()): GuestInvoiceDraft {
  const today = now.toISOString().slice(0, 10);
  return {
    clientName: DEMO_PRELOADED_CLIENT.name,
    clientEmail: DEMO_PRELOADED_CLIENT.email,
    clientType: DEMO_PRELOADED_CLIENT.type,
    clientSiren: DEMO_PRELOADED_CLIENT.siren,
    lines: DEMO_PRELOADED_LINES,
    issueDate: today,
    dueDate: computeDueDate(today, "30d"),
    paymentTerms: "30d",
    note: "",
    updated_at: now.getTime(),
  };
}

export function hydrateGuestDraft(storedJson: string | null, now = new Date()): GuestInvoiceDraft {
  const today = now.toISOString().slice(0, 10);
  const fallback = defaultGuestDraft(now);
  if (!storedJson) return fallback;

  try {
    const parsed = JSON.parse(storedJson);
    if (!parsed || typeof parsed !== "object") return fallback;

    // Règle 2 : si > 7 jours ou pas de timestamp -> reset complet aux données de démo préchargées
    if (isDraftExpired(parsed.updated_at, now.getTime())) {
      return fallback;
    }

    // Règle 1 : à l'ouverture, dates toujours réinitialisées à aujourd'hui
    const terms = typeof parsed.paymentTerms === "string" ? parsed.paymentTerms : "30d";
    const freshDueDate = computeDueDate(today, terms);

    return {
      clientName: typeof parsed.clientName === "string" ? parsed.clientName : fallback.clientName,
      clientEmail: typeof parsed.clientEmail === "string" ? parsed.clientEmail : fallback.clientEmail,
      clientType: parsed.clientType === "b2b" || parsed.clientType === "b2c" ? parsed.clientType : fallback.clientType,
      clientSiren: typeof parsed.clientSiren === "string" ? parsed.clientSiren : (parsed.clientName === DEMO_PRELOADED_CLIENT.name ? DEMO_PRELOADED_CLIENT.siren : undefined),
      lines: Array.isArray(parsed.lines) && parsed.lines.length > 0
        ? parsed.lines.map((l: any) => ({
            description: l && typeof l.description === "string" ? l.description : "",
            quantity: l && typeof l.quantity === "number" ? l.quantity : 1,
            unitPrice: l && typeof l.unitPrice === "number" ? l.unitPrice : 0,
            nature: l && (l.nature === "goods" || l.nature === "service") ? l.nature : "service",
          }))
        : fallback.lines,
      issueDate: today,
      dueDate: freshDueDate,
      paymentTerms: terms,
      note: typeof parsed.note === "string" ? parsed.note : fallback.note,
      updated_at: now.getTime(),
    };
  } catch {
    return fallback;
  }
}
