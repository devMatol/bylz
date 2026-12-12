import type { ClientType, ItemNature, DiscountType } from "../types/database";

export interface GuestInvoiceLine {
  description: string;
  quantity: number;
  unitPrice: number;
  nature: ItemNature;
  discount_type?: DiscountType | null;
  discount_value?: number;
}

export interface GuestInvoiceDraft {
  clientName: string;
  clientEmail: string;
  clientType: ClientType;
  clientSiren?: string;
  lines: GuestInvoiceLine[];
  discount_type?: DiscountType | null;
  discount_value?: number;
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

/**
 * Valide un numéro SIREN français (9 chiffres) selon la formule de Luhn.
 * Rejette les chaînes nulles, de longueur != 9, composées uniquement de zéros ou dont la somme Luhn != 0 mod 10.
 */
export function isValidSiren(siren: unknown): boolean {
  if (typeof siren !== "string") return false;
  const cleaned = siren.replace(/\s/g, "");
  if (!/^\d{9}$/.test(cleaned)) return false;
  if (/^0{9}$/.test(cleaned)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let digit = parseInt(cleaned[i], 10);
    // Algorithme de Luhn sur 9 chiffres (longueur impaire) :
    // Indices impairs (1, 3, 5, 7) ont un poids de 2
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

export interface DraftMigrationPlan {
  shouldCreateClient: boolean;
  clientType?: ClientType;
  clientName?: string;
  clientSiren?: string | null;
  clientEmail?: string | null;
  note: string;
  lines: GuestInvoiceLine[];
  isDemoClient: boolean;
}

export function isDemoClient(name: unknown): boolean {
  if (typeof name !== "string") return false;
  const trimmed = name.trim().toLowerCase();
  return trimmed === "acme studio sarl" || trimmed === "acme studio";
}

export function planDraftMigration(draft: GuestInvoiceDraft | null | undefined): DraftMigrationPlan | null {
  if (!draft) return null;

  const rawLines = Array.isArray(draft.lines) ? draft.lines : [];
  const validLines = rawLines.filter(
    (l) => l && typeof l.description === "string" && l.description.trim() !== "" && Number(l.quantity) > 0 && Number(l.unitPrice) >= 0
  );
  const finalLines = validLines.length > 0 ? validLines : DEMO_PRELOADED_LINES;

  const rawName = typeof draft.clientName === "string" ? draft.clientName.trim() : "";
  const baseNote = typeof draft.note === "string" ? draft.note.trim() : "";
  const isDemo = !rawName || isDemoClient(rawName);

  // Cas 1 : client de démo non modifié (Acme Studio SARL)
  // Règle : on NE crée PAS ce client, on importe seulement les lignes dans un brouillon sans client.
  if (isDemo) {
    return {
      shouldCreateClient: false,
      isDemoClient: true,
      note: baseNote,
      lines: finalLines,
    };
  }

  // Cas 2 : client B2C
  if (draft.clientType === "b2c") {
    return {
      shouldCreateClient: true,
      clientType: "b2c",
      clientName: rawName,
      clientSiren: null,
      clientEmail: draft.clientEmail?.trim() || null,
      note: baseNote,
      lines: finalLines,
      isDemoClient: false,
    };
  }

  // Cas 3 : client B2B avec SIREN valide (9 chiffres + clé de Luhn)
  const sirenInput = draft.clientSiren ? String(draft.clientSiren).replace(/\s/g, "") : "";
  if (isValidSiren(sirenInput)) {
    return {
      shouldCreateClient: true,
      clientType: "b2b",
      clientName: rawName,
      clientSiren: sirenInput,
      clientEmail: draft.clientEmail?.trim() || null,
      note: baseNote,
      lines: finalLines,
      isDemoClient: false,
    };
  }

  // Cas 4 : client B2B saisi sans SIREN valide
  // Règle : on n'importe pas le client et on garde son nom en note du brouillon.
  const noteWithClient = `Client : ${rawName}${baseNote ? `\n${baseNote}` : ""}`;
  return {
    shouldCreateClient: false,
    isDemoClient: false,
    note: noteWithClient,
    lines: finalLines,
  };
}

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
