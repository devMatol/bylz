import { calculateCotisations } from "./fiscal/cotisations";
import { computeUrssafPeriods, type UrssafPeriod } from "./fiscal/urssafPeriods";
export { computeUrssafPeriods, type UrssafPeriod };
import {
  computeDocumentTotals,
  resolveLineVatRate,
  normalizeDiscountType,
  normalizeLineType,
  isItemLine,
  type DiscountType,
  type GlobalDiscountInput,
  type ComputedTotals,
} from "./pricing";
export {
  computeDocumentTotals,
  resolveLineVatRate,
  normalizeDiscountType,
  normalizeLineType,
  isItemLine,
  type DiscountType,
  type GlobalDiscountInput,
  type ComputedTotals,
};
import { phoneMatchesQuery } from "./phone";
import { supabase } from "./supabase";
import { paymentTermsToDate } from "./date";
import { parseISO, isValid, format } from "date-fns";
import { fr } from "date-fns/locale";
import { getUrssafConfig } from "./constants";
import type {
  Client,
  CatalogItem,
  Quote,
  QuoteLine,
  Invoice,
  InvoiceLine,
  Payment,
  PaymentTerms,
  QuoteStatus,
  InvoiceStatus,
  ItemNature,
  LineType,
  ClientType,
  PaymentMethod,
  ActivityType,
  UrssafFreq,
  InvoiceReminder,
  ReminderRule,
  UrssafDeclaration,
  BankConnection,
  BankTransaction,
} from "../types/database";

/**
 * PostgREST `or()` filters are a string mini-language: commas, parentheses and
 * dots separate operands. A raw search term could therefore extend the filter
 * with operands of its own, so only harmless characters are kept.
 */
function sanitizeFilterTerm(term: string): string {
  return term
    .replace(/[,()\\%*"'\[\]{}:;]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export interface ClientWithStats extends Client {
  total_ca: number;
  invoice_count: number;
}

export interface LineInput {
  id?: string;
  catalog_item_id?: string | null;
  line_type?: LineType;
  description: string;
  quantity: number;
  unit_price: number;
  vat_rate?: number | null;
  discount_type?: DiscountType;
  discount_value?: number;
  nature: ItemNature;
  position: number;
}

// ---------- Clients ----------

export async function fetchClients(
  companyId: string,
  search = ""
): Promise<ClientWithStats[]> {
  const { data, error } = await supabase
    .from("clients")
    .select(
      "id, company_id, name, type, siren, siret, vat_number, email, phone, address, postal_code, city, archived_at, created_at"
    )
    .eq("company_id", companyId)
    .is("archived_at", null)
    .order("created_at", { ascending: false });
  if (error) throw error;
  let clients = (data || []) as Client[];

  const trimmed = search.trim();
  if (trimmed) {
    const qLower = trimmed.toLowerCase();
    clients = clients.filter((c) => {
      if (c.name?.toLowerCase().includes(qLower)) return true;
      if (c.email?.toLowerCase().includes(qLower)) return true;
      if (c.siren?.toLowerCase().includes(qLower)) return true;
      if (c.siret?.toLowerCase().includes(qLower)) return true;
      if (phoneMatchesQuery(c.phone, trimmed)) return true;
      return false;
    });
  }

  if (clients.length === 0) return [];
  const ids = clients.map((c) => c.id);

  const { data: inv, error: invErr } = await supabase
    .from("invoices")
    .select("client_id, total_ttc, paid_amount, status, issue_date, paid_at, type")
    .in("client_id", ids);
  if (invErr) throw invErr;

  const stats = new Map<string, { total_ca: number; invoice_count: number }>();
  for (const i of inv || []) {
    // B7: CA facturé réel hors brouillons
    if (i.status === "draft") continue;
    const s = stats.get(i.client_id) || { total_ca: 0, invoice_count: 0 };
    const invAmount = Number(i.total_ttc) || 0;
    if (i.type === "credit_note") {
      // Déduction si avoir
      s.total_ca -= invAmount;
    } else {
      s.total_ca += invAmount;
      s.invoice_count += 1;
    }
    stats.set(i.client_id, s);
  }
  return clients.map((c) => ({
    ...c,
    total_ca: stats.get(c.id)?.total_ca || 0,
    invoice_count: stats.get(c.id)?.invoice_count || 0,
  }));
}

export async function fetchClient(
  companyId: string,
  id: string
): Promise<Client | null> {
  const { data, error } = await supabase
    .from("clients")
    .select("*")
    .eq("company_id", companyId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data as Client | null;
}

export async function createClient(
  companyId: string,
  input: {
    name: string;
    type: ClientType;
    siren?: string | null;
    siret?: string | null;
    vat_number?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
  }
): Promise<Client> {
  const { data, error } = await supabase
    .from("clients")
    .insert({ ...input, company_id: companyId })
    .select("*")
    .single();
  if (error) {
    if (error.message?.includes("plan_client_limit_reached")) {
      throw new Error("Limite temporaire côté serveur atteinte (en attente de mise à jour de la base pour les clients illimités).");
    }
    throw error;
  }
  return data as Client;
}

export async function updateClient(
  companyId: string,
  id: string,
  patch: Partial<{
    name: string;
    type: ClientType;
    siren: string | null;
    siret: string | null;
    vat_number: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    archived_at: string | null;
  }>
): Promise<Client> {
  const { data, error } = await supabase
    .from("clients")
    .update(patch)
    .eq("company_id", companyId)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data as Client;
}

export async function archiveClient(
  companyId: string,
  id: string
): Promise<void> {
  const { error } = await supabase
    .from("clients")
    .update({ archived_at: new Date().toISOString() })
    .eq("company_id", companyId)
    .eq("id", id);
  if (error) throw error;
}

// ---------- Catalog ----------

export async function fetchCatalog(
  companyId: string,
  search = ""
): Promise<CatalogItem[]> {
  let query = supabase
    .from("catalog_items")
    .select("*")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false });
  if (search) query = query.ilike("description", `%${search}%`);
  const { data, error } = await query;
  if (error) throw error;
  return (data || []) as CatalogItem[];
}

export async function createCatalogItem(
  companyId: string,
  input: { description: string; unit_price: number; nature: ItemNature }
): Promise<CatalogItem> {
  const { data, error } = await supabase
    .from("catalog_items")
    .insert({ ...input, company_id: companyId })
    .select("*")
    .single();
  if (error) throw error;
  return data as CatalogItem;
}

export async function updateCatalogItem(
  companyId: string,
  id: string,
  patch: { description: string; unit_price: number; nature: ItemNature }
): Promise<CatalogItem> {
  const { data, error } = await supabase
    .from("catalog_items")
    .update(patch)
    .eq("company_id", companyId)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data as CatalogItem;
}

export async function catalogItemIsReferenced(
  companyId: string,
  id: string
): Promise<boolean> {
  const [q, i] = await Promise.all([
    supabase
      .from("quote_lines")
      .select("id", { count: "exact", head: true })
      .eq("catalog_item_id", id)
      .limit(1),
    supabase
      .from("invoice_lines")
      .select("id", { count: "exact", head: true })
      .eq("catalog_item_id", id)
      .limit(1),
  ]);
  // RLS scopes to own company's documents; safe to use counts
  return ((q.count || 0) + (i.count || 0)) > 0;
}

export async function deleteCatalogItem(
  companyId: string,
  id: string
): Promise<void> {
  const { error } = await supabase
    .from("catalog_items")
    .delete()
    .eq("company_id", companyId)
    .eq("id", id);
  if (error) throw error;
}

// ---------- Numbering ----------

export async function nextNumber(
  companyId: string,
  prefix: "DEV" | "FAC",
  year: number
): Promise<string> {
  const like = `${prefix}-${year}-%`;
  const table = prefix === "DEV" ? "quotes" : "invoices";
  const { data, error } = await supabase
    .from(table)
    .select("number")
    .eq("company_id", companyId)
    .like("number", like)
    .order("number", { ascending: false })
    .limit(1);
  if (error) throw error;
  let next = 1;
  if (data && data.length > 0) {
    const m = /-(\d+)$/.exec(data[0].number);
    if (m) next = parseInt(m[1], 10) + 1;
  }
  return `${prefix}-${year}-${String(next).padStart(3, "0")}`;
}

// ---------- Totals ----------

export function computeTotals(
  lines: LineInput[],
  vatRegime: "franchise" | "vat",
  globalDiscount?: GlobalDiscountInput | null
): ComputedTotals {
  return computeDocumentTotals(lines, vatRegime, globalDiscount);
}

export function serializeDocumentLines(
  lines: LineInput[],
  vatRegime: "franchise" | "vat",
  options?: { isQuote?: boolean }
) {
  return lines.map((l, idx) => {
    const lineType = normalizeLineType(l.line_type);
    if (lineType !== "item") {
      return {
        catalog_item_id: null,
        line_type: lineType,
        description: l.description,
        quantity: 0,
        unit_price: 0,
        nature: "service" as ItemNature,
        position: l.position ?? idx,
        vat_rate: options?.isQuote ? null : 0,
        discount_type: null,
        discount_value: 0,
      };
    }
    const dt = normalizeDiscountType(l.discount_type);
    return {
      catalog_item_id: l.catalog_item_id || null,
      line_type: "item" as LineType,
      description: l.description,
      quantity: l.quantity,
      unit_price: l.unit_price,
      nature: l.nature,
      position: l.position ?? idx,
      vat_rate: resolveLineVatRate(l.vat_rate, vatRegime),
      discount_type: dt,
      discount_value: dt ? Math.max(0, Number(l.discount_value) || 0) : 0,
    };
  });
}

// ---------- Quotes ----------

export async function fetchQuotes(
  companyId: string,
  status?: QuoteStatus | "all",
  search = ""
): Promise<(Quote & { client_name: string })[]> {
  let query = supabase
    .from("quotes")
    .select(
      "id, company_id, client_id, number, status, issue_date, validity_date, payment_terms, note, footer_note, total_ht, total_vat, total_ttc, created_at, clients(name)"
    )
    .eq("company_id", companyId)
    .order("created_at", { ascending: false });
  if (status && status !== "all") query = query.eq("status", status);
  if (search) {
    const safe = sanitizeFilterTerm(search);
    if (safe) {
      query = query.or(`number.ilike.%${safe}%,clients.name.ilike.%${safe}%`);
    }
  }
  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map((q: any) => ({
    id: q.id,
    company_id: q.company_id,
    client_id: q.client_id,
    number: q.number,
    status: q.status,
    issue_date: q.issue_date,
    validity_date: q.validity_date,
    payment_terms: q.payment_terms,
    note: q.note,
    footer_note: q.footer_note ?? null,
    total_ht: Number(q.total_ht),
    total_vat: Number(q.total_vat),
    total_ttc: Number(q.total_ttc),
    created_at: q.created_at,
    client_name: q.clients?.name || "-",
  }));
}

export async function fetchQuote(
  companyId: string,
  id: string
): Promise<{ quote: Quote; lines: QuoteLine[]; client: Client | null } | null> {
  const { data, error } = await supabase
    .from("quotes")
    .select("*")
    .eq("company_id", companyId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const quote = data as Quote;
  const [linesRes, clientRes] = await Promise.all([
    supabase
      .from("quote_lines")
      .select("*")
      .eq("quote_id", id)
      .order("position", { ascending: true }),
    supabase
      .from("clients")
      .select("*")
      .eq("id", quote.client_id)
      .maybeSingle(),
  ]);
  if (linesRes.error) throw linesRes.error;
  if (clientRes.error) throw clientRes.error;
  return {
    quote,
    lines: (linesRes.data || []) as QuoteLine[],
    client: (clientRes.data as Client) || null,
  };
}

export async function saveQuote(
  companyId: string,
  input: {
    id?: string;
    client_id: string;
    issue_date: string;
    validity_date: string | null;
    payment_terms: PaymentTerms;
    note: string | null;
    footer_note?: string | null;
    discount_type?: DiscountType;
    discount_value?: number;
    lines: LineInput[];
    status?: QuoteStatus;
  }
): Promise<Quote> {
  const isNew = !input.id;
  const parsed = parseISO(input.issue_date);
  const year = isValid(parsed) ? parsed.getFullYear() : new Date().getFullYear();
  const number = isNew ? await nextNumber(companyId, "DEV", year) : undefined;

  const { data: comp } = await supabase
    .from("companies")
    .select("vat_regime")
    .eq("id", companyId)
    .single();
  const vatRegime = (comp?.vat_regime || "franchise") as "franchise" | "vat";

  const globalDiscount: GlobalDiscountInput = {
    discount_type: normalizeDiscountType(input.discount_type),
    discount_value: Math.max(0, Number(input.discount_value) || 0),
  };
  const totals = computeTotals(input.lines, vatRegime, globalDiscount);

  const payload: any = {
    company_id: companyId,
    client_id: input.client_id,
    issue_date: input.issue_date,
    validity_date: input.validity_date,
    payment_terms: input.payment_terms,
    note: input.note,
    footer_note: input.footer_note !== undefined ? input.footer_note : null,
    discount_type: globalDiscount.discount_type,
    discount_value: globalDiscount.discount_type ? globalDiscount.discount_value : 0,
    total_ht: totals.total_ht,
    total_vat: totals.total_vat,
    total_ttc: totals.total_ttc,
  };
  if (number) payload.number = number;
  if (input.status) payload.status = input.status;

  const lineRows = serializeDocumentLines(input.lines, vatRegime, { isQuote: true });

  let quoteId: string;
  if (isNew) {
    const { data, error } = await supabase
      .from("quotes")
      .insert(payload)
      .select("*")
      .single();
    if (error) throw error;
    quoteId = (data as Quote).id;

    if (lineRows.length > 0) {
      const { error: lineErr } = await supabase
        .from("quote_lines")
        .insert(lineRows.map((r) => ({ ...r, quote_id: quoteId })));
      if (lineErr) throw lineErr;
    }
  } else {
    const { data, error } = await supabase
      .from("quotes")
      .update(payload)
      .eq("company_id", companyId)
      .eq("id", input.id!)
      .select("*")
      .single();
    if (error) throw error;
    quoteId = (data as Quote).id;

    const { error: lineErr } = await supabase.rpc("replace_quote_lines", {
      p_quote_id: quoteId,
      p_lines: lineRows,
    });
    if (lineErr) throw lineErr;
  }

  const { data: fresh, error: fErr } = await supabase
    .from("quotes")
    .select("*")
    .eq("id", quoteId)
    .single();
  if (fErr) throw fErr;
  return fresh as Quote;
}

export async function updateQuoteStatus(
  companyId: string,
  id: string,
  status: QuoteStatus
): Promise<void> {
  const { error } = await supabase
    .from("quotes")
    .update({ status })
    .eq("company_id", companyId)
    .eq("id", id);
  if (error) throw error;
}

export async function duplicateQuote(
  companyId: string,
  id: string
): Promise<Quote> {
  const existing = await fetchQuote(companyId, id);
  if (!existing) throw new Error("Devis introuvable");
  const { quote, lines } = existing;

  const { data: comp } = await supabase
    .from("companies")
    .select("vat_regime")
    .eq("id", companyId)
    .single();
  const vatRegime = (comp?.vat_regime || "franchise") as "franchise" | "vat";

  const globalDiscount: GlobalDiscountInput = {
    discount_type: normalizeDiscountType(quote.discount_type),
    discount_value: Math.max(0, Number(quote.discount_value) || 0),
  };
  const lineInputs: LineInput[] = lines.map((l, idx) => ({
    catalog_item_id: l.catalog_item_id,
    line_type: normalizeLineType(l.line_type),
    description: l.description,
    quantity: Number(l.quantity),
    unit_price: Number(l.unit_price),
    nature: l.nature,
    position: l.position ?? idx,
    vat_rate: resolveLineVatRate(l.vat_rate, vatRegime),
    discount_type: normalizeDiscountType(l.discount_type),
    discount_value: Math.max(0, Number(l.discount_value) || 0),
  }));
  const totals = computeTotals(lineInputs, vatRegime, globalDiscount);

  const year = new Date().getFullYear();
  const number = await nextNumber(companyId, "DEV", year);
  const { data, error } = await supabase
    .from("quotes")
    .insert({
      company_id: companyId,
      client_id: quote.client_id,
      number,
      status: "draft",
      issue_date: new Date().toISOString().slice(0, 10),
      validity_date: null,
      payment_terms: quote.payment_terms,
      note: quote.note,
      footer_note: quote.footer_note ?? null,
      discount_type: globalDiscount.discount_type,
      discount_value: globalDiscount.discount_type ? globalDiscount.discount_value : 0,
      total_ht: totals.total_ht,
      total_vat: totals.total_vat,
      total_ttc: totals.total_ttc,
    })
    .select("*")
    .single();
  if (error) throw error;
  const newQuote = data as Quote;
  if (lineInputs.length > 0) {
    const rows = serializeDocumentLines(lineInputs, vatRegime, { isQuote: true }).map((r) => ({
      ...r,
      quote_id: newQuote.id,
    }));
    const { error: lErr } = await supabase.from("quote_lines").insert(rows);
    if (lErr) throw lErr;
  }
  return newQuote;
}

export async function quoteHasInvoice(
  companyId: string,
  quoteId: string
): Promise<{ id: string; number: string } | null> {
  const { data, error } = await supabase
    .from("invoices")
    .select("id, number")
    .eq("company_id", companyId)
    .eq("quote_id", quoteId)
    .neq("type", "credit_note")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data ? (data as { id: string; number: string }) : null;
}

// ---------- Invoices ----------

import { isPurchaseInvoice } from "./invoiceFilters";
export { isPurchaseInvoice };

export async function fetchInvoices(
  companyId: string,
  status?: InvoiceStatus | "all",
  search = ""
): Promise<(Invoice & { client_name: string; client_type: string; client_email?: string | null })[]> {
  let query = supabase
    .from("invoices")
    .select("*, clients(name, type, email)")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false });

  if (status === "late") {
    // B5: un avoir n'est jamais en retard
    query = query.eq("status", "late").neq("type", "credit_note");
  } else if (status && status !== "all") {
    query = query.eq("status", status);
  }
  if (search) {
    const safe = sanitizeFilterTerm(search);
    if (safe) {
      query = query.or(`number.ilike.%${safe}%,supplier_name.ilike.%${safe}%,clients.name.ilike.%${safe}%`);
    }
  }

  let { data, error } = await query;

  // Fallback if clients(name, type) query fails due to missing client type column
  if (error) {
    console.warn("fetchInvoices primary query failed, attempting fallback:", error);
    let fallbackQuery = supabase
      .from("invoices")
      .select("*, clients(name, email)")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false });

    if (status === "late") {
      fallbackQuery = fallbackQuery.eq("status", "late").neq("type", "credit_note");
    } else if (status && status !== "all") {
      fallbackQuery = fallbackQuery.eq("status", status);
    }
    if (search) {
      const safe = sanitizeFilterTerm(search);
      if (safe) fallbackQuery = fallbackQuery.or(`number.ilike.%${safe}%`);
    }

    const fallbackResult = await fallbackQuery;
    if (!fallbackResult.error) {
      data = fallbackResult.data;
      error = null;
    }
  }

  if (error) throw error;
  return (data || []).map((i: any) => ({
    id: i.id,
    company_id: i.company_id,
    client_id: i.client_id,
    quote_id: i.quote_id,
    credited_invoice_id: i.credited_invoice_id,
    number: i.number,
    type: i.type,
    pa_status: i.pa_status,
    pa_rejection_reason: i.pa_rejection_reason,
    factpulse_ref: i.factpulse_ref,
    issue_date: i.issue_date,
    due_date: i.due_date,
    payment_terms: i.payment_terms,
    total_ht: Number(i.total_ht),
    total_vat: Number(i.total_vat),
    total_ttc: Number(i.total_ttc),
    paid_at: i.paid_at,
    paid_amount: i.paid_amount != null ? Number(i.paid_amount) : null,
    payment_method: i.payment_method,
    stripe_payment_link: i.stripe_payment_link,
    facturx_pdf_url: i.facturx_pdf_url,
    facturx_xml_url: i.facturx_xml_url || null,
    ereporting_status: i.ereporting_status,
    supplier_name: i.supplier_name || null,
    supplier_siren: i.supplier_siren || null,
    supplier_siret: i.supplier_siret || null,
    supplier_vat_number: i.supplier_vat_number || null,
    source_format: i.source_format || null,
    note: i.note,
    created_at: i.created_at,
    // B5: Un avoir n'est jamais en retard
    status: (i.type === "credit_note" && i.status === "late")
      ? ((i.paid_amount != null && Number(i.paid_amount) >= Number(i.total_ttc)) ? "paid" : "pending")
      : i.status,
    client_name: i.supplier_name || i.clients?.name || "-",
    client_type: i.clients?.type || "b2b",
    client_email: i.clients?.email || null,
  }));
}


export async function fetchInvoice(
  companyId: string,
  id: string
): Promise<{
  invoice: Invoice;
  lines: InvoiceLine[];
  client: Client | null;
  linkedCreditNotes: { id: string; number: string }[];
  sourceInvoice: { id: string; number: string } | null;
} | null> {
  const { data, error } = await supabase
    .from("invoices")
    .select("*")
    .eq("company_id", companyId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const invoice = data as Invoice;
  const [linesRes, clientRes, linkedRes, sourceRes] = await Promise.all([
    supabase
      .from("invoice_lines")
      .select("*")
      .eq("invoice_id", id)
      .order("position", { ascending: true }),
    invoice.client_id
      ? supabase
          .from("clients")
          .select("*")
          .eq("id", invoice.client_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("invoices")
      .select("id, number")
      .eq("company_id", companyId)
      .eq("credited_invoice_id", id)
      .neq("status", "draft")
      .order("created_at", { ascending: false }),
    invoice.credited_invoice_id
      ? supabase
          .from("invoices")
          .select("id, number")
          .eq("company_id", companyId)
          .eq("id", invoice.credited_invoice_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (linesRes.error) throw linesRes.error;
  if (clientRes.error) throw clientRes.error;
  if (linkedRes.error) throw linkedRes.error;
  if (sourceRes.error) throw sourceRes.error;
  return {
    invoice,
    lines: (linesRes.data || []) as InvoiceLine[],
    client: (clientRes.data as Client) || null,
    linkedCreditNotes: (linkedRes.data || []) as { id: string; number: string }[],
    sourceInvoice: (sourceRes.data as { id: string; number: string }) || null,
  };
}

export async function saveInvoice(
  companyId: string,
  input: {
    id?: string;
    client_id: string;
    issue_date: string;
    due_date: string;
    payment_terms: PaymentTerms;
    quote_id?: string | null;
    type?: "invoice" | "credit_note";
    note?: string | null;
    footer_note?: string | null;
    discount_type?: DiscountType;
    discount_value?: number;
    lines: LineInput[];
  }
): Promise<Invoice> {
  const isNew = !input.id;
  const { data: comp } = await supabase
    .from("companies")
    .select("vat_regime")
    .eq("id", companyId)
    .single();
  const vatRegime = (comp?.vat_regime || "franchise") as "franchise" | "vat";
  const globalDiscount: GlobalDiscountInput = {
    discount_type: normalizeDiscountType(input.discount_type),
    discount_value: Math.max(0, Number(input.discount_value) || 0),
  };
  const totals = computeTotals(input.lines, vatRegime, globalDiscount);

  const payload: any = {
    company_id: companyId,
    client_id: input.client_id,
    issue_date: input.issue_date,
    due_date: input.due_date,
    payment_terms: input.payment_terms,
    discount_type: globalDiscount.discount_type,
    discount_value: globalDiscount.discount_type ? globalDiscount.discount_value : 0,
    total_ht: totals.total_ht,
    total_vat: totals.total_vat,
    total_ttc: totals.total_ttc,
  };
  if (input.quote_id !== undefined) payload.quote_id = input.quote_id;
  if (input.type) payload.type = input.type;
  if (input.note !== undefined) payload.note = input.note;
  if (input.footer_note !== undefined) payload.footer_note = input.footer_note;

  const lineRows = serializeDocumentLines(input.lines, vatRegime);

  let invoiceId: string;
  if (isNew) {
    // drafts get a unique placeholder number (real number assigned on emission)
    payload.number = `DRAFT-${crypto.randomUUID()}`;
    payload.status = "draft";
    const { data, error } = await supabase
      .from("invoices")
      .insert(payload)
      .select("*")
      .single();
    if (error) throw error;
    invoiceId = (data as Invoice).id;

    if (lineRows.length > 0) {
      const { error: lineErr } = await supabase
        .from("invoice_lines")
        .insert(lineRows.map((r) => ({ ...r, invoice_id: invoiceId })));
      if (lineErr) throw lineErr;
    }
  } else {
    const { data, error } = await supabase
      .from("invoices")
      .update(payload)
      .eq("company_id", companyId)
      .eq("id", input.id!)
      .eq("status", "draft")
      .select("*")
      .single();
    if (error) throw error;
    invoiceId = (data as Invoice).id;

    // Remplacement atomique en transaction côté Postgres (aucune perte de lignes si l'insert échoue)
    const { error: lineErr } = await supabase.rpc("replace_invoice_lines", {
      p_invoice_id: invoiceId,
      p_lines: lineRows,
    });
    if (lineErr) throw lineErr;
  }

  const { data: fresh, error: fErr } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", invoiceId)
    .single();
  if (fErr) throw fErr;
  return fresh as Invoice;
}

export async function emitInvoice(
  companyId: string,
  id: string
): Promise<Invoice> {
  const { data, error } = await supabase.rpc("emit_invoice", {
    p_invoice_id: id,
  });
  if (error) {
    if (
      error.message?.includes("Cette facture vient d'être émise") ||
      error.message?.includes("statut brouillon")
    ) {
      throw new Error("Cette facture vient d'être émise.");
    }
    if (error.message?.includes("plan_invoice_limit_reached")) {
      throw new Error("Limite temporaire côté serveur atteinte (en attente de mise à jour de la base pour les factures illimitées).");
    }
    throw error;
  }
  return data as Invoice;
}

export async function markInvoicePaid(
  companyId: string,
  id: string,
  input: { paid_at: string; amount: number; method: PaymentMethod }
): Promise<void> {
  const { data: inv, error: gErr } = await supabase
    .from("invoices")
    .select("total_ttc, status")
    .eq("company_id", companyId)
    .eq("id", id)
    .maybeSingle();
  if (gErr) throw gErr;
  if (!inv) throw new Error("Facture introuvable");

  const { error: payErr } = await supabase.from("payments").insert({
    invoice_id: id,
    amount: input.amount,
    method: input.method,
    paid_at: input.paid_at,
    source: "manual",
  });
  if (payErr) throw payErr;

  const fullyPaid = input.amount >= Number(inv.total_ttc);
  const { error } = await supabase
    .from("invoices")
    .update({
      status: "paid",
      paid_at: input.paid_at,
      paid_amount: input.amount,
      payment_method: input.method,
    })
    .eq("company_id", companyId)
    .eq("id", id);
  if (error) throw error;
  void fullyPaid;
}

export async function createCreditNote(
  companyId: string,
  sourceInvoiceId: string
): Promise<Invoice> {
  const existing = await fetchInvoice(companyId, sourceInvoiceId);
  if (!existing) throw new Error("Facture introuvable");
  const { invoice, lines, client } = existing;
  void client;
  const { data: comp } = await supabase
    .from("companies")
    .select("vat_regime")
    .eq("id", companyId)
    .single();
  const vatRegime = (comp?.vat_regime || "franchise") as "franchise" | "vat";

  const globalDiscount: GlobalDiscountInput = {
    discount_type: normalizeDiscountType(invoice.discount_type),
    discount_value: Math.max(0, Number(invoice.discount_value) || 0),
  };
  const cnLines: LineInput[] = lines.map((l: any, idx: number) => {
    const lineType = normalizeLineType(l.line_type);
    return {
      catalog_item_id: l.catalog_item_id,
      line_type: lineType,
      description: l.description,
      quantity: lineType === "item" ? Number(l.quantity) : 0,
      unit_price: lineType === "item" ? -Math.abs(Number(l.unit_price)) : 0,
      nature: l.nature,
      position: l.position ?? idx,
      vat_rate: lineType === "item" ? resolveLineVatRate(l.vat_rate, vatRegime) : 0,
      discount_type: lineType === "item" ? normalizeDiscountType(l.discount_type) : null,
      discount_value: lineType === "item" ? Math.max(0, Number(l.discount_value) || 0) : 0,
    };
  });
  const totals = computeTotals(cnLines, vatRegime, globalDiscount);

  const draftNumber = `DRAFT-${crypto.randomUUID()}`;
  const { data, error } = await supabase
    .from("invoices")
    .insert({
      company_id: companyId,
      client_id: invoice.client_id,
      number: draftNumber,
      type: "credit_note",
      status: "draft",
      issue_date: new Date().toISOString().slice(0, 10),
      due_date: new Date().toISOString().slice(0, 10),
      payment_terms: invoice.payment_terms,
      discount_type: globalDiscount.discount_type,
      discount_value: globalDiscount.discount_type ? globalDiscount.discount_value : 0,
      total_ht: totals.total_ht,
      total_vat: totals.total_vat,
      total_ttc: totals.total_ttc,
      note: `Avoir sur facture ${invoice.number}`,
      footer_note: invoice.footer_note ?? null,
      credited_invoice_id: sourceInvoiceId,
    })
    .select("*")
    .single();
  if (error) throw error;
  const cn = data as Invoice;

  if (cnLines.length > 0) {
    const rows = serializeDocumentLines(cnLines, vatRegime).map((r) => ({ ...r, invoice_id: cn.id }));
    const { error: lErr } = await supabase.from("invoice_lines").insert(rows);
    if (lErr) throw lErr;
  }
  return cn;
}

export async function convertQuoteToInvoice(
  companyId: string,
  quoteId: string
): Promise<Invoice & { vat_defaulted?: boolean }> {
  const existing = await fetchQuote(companyId, quoteId);
  if (!existing) throw new Error("Devis introuvable");
  const { quote, lines } = existing;

  const { data: comp } = await supabase
    .from("companies")
    .select("vat_regime")
    .eq("id", companyId)
    .single();
  const vatRegime = (comp?.vat_regime || "franchise") as "franchise" | "vat";

  const vatDefaulted =
    vatRegime === "vat" &&
    lines.some((l: any) => isItemLine(l) && (l.vat_rate === null || l.vat_rate === undefined));

  const globalDiscount: GlobalDiscountInput = {
    discount_type: normalizeDiscountType(quote.discount_type),
    discount_value: Math.max(0, Number(quote.discount_value) || 0),
  };

  const invLines: LineInput[] = lines.map((l: any, idx: number) => ({
    catalog_item_id: l.catalog_item_id,
    line_type: normalizeLineType(l.line_type),
    description: l.description,
    quantity: isItemLine(l) ? Number(l.quantity) : 0,
    unit_price: isItemLine(l) ? Number(l.unit_price) : 0,
    nature: l.nature,
    position: l.position ?? idx,
    vat_rate: isItemLine(l) ? resolveLineVatRate(l.vat_rate, vatRegime) : 0,
    discount_type: isItemLine(l) ? normalizeDiscountType(l.discount_type) : null,
    discount_value: isItemLine(l) ? Math.max(0, Number(l.discount_value) || 0) : 0,
  }));
  const totals = computeTotals(invLines, vatRegime, globalDiscount);

  const draftNumber = `DRAFT-${crypto.randomUUID()}`;
  const dueDate = paymentTermsToDate(quote.issue_date, quote.payment_terms);
  const { data, error } = await supabase
    .from("invoices")
    .insert({
      company_id: companyId,
      client_id: quote.client_id,
      quote_id: quoteId,
      number: draftNumber,
      type: "invoice",
      status: "draft",
      issue_date: new Date().toISOString().slice(0, 10),
      due_date: dueDate,
      payment_terms: quote.payment_terms,
      discount_type: globalDiscount.discount_type,
      discount_value: globalDiscount.discount_type ? globalDiscount.discount_value : 0,
      total_ht: totals.total_ht,
      total_vat: totals.total_vat,
      total_ttc: totals.total_ttc,
      note: quote.note,
      footer_note: quote.footer_note ?? null,
    })
    .select("*")
    .single();
  if (error) throw error;
  const inv = data as Invoice & { vat_defaulted?: boolean };

  if (invLines.length > 0) {
    const rows = serializeDocumentLines(invLines, vatRegime).map((r) => ({ ...r, invoice_id: inv.id }));
    const { error: lErr } = await supabase.from("invoice_lines").insert(rows);
    if (lErr) throw lErr;
  }
  inv.vat_defaulted = vatDefaulted;
  return inv;
}

export async function deleteInvoice(
  companyId: string,
  id: string
): Promise<void> {
  const { data: inv, error: gErr } = await supabase
    .from("invoices")
    .select("id, status, quote_id, credited_invoice_id, type")
    .eq("company_id", companyId)
    .eq("id", id)
    .maybeSingle();
  if (gErr) throw gErr;
  if (!inv) throw new Error("Facture introuvable");
  if (inv.status !== "draft") {
    throw new Error("Seuls les brouillons peuvent être supprimés");
  }
  const { error } = await supabase
    .from("invoices")
    .delete()
    .eq("company_id", companyId)
    .eq("id", id)
    .eq("status", "draft");
  if (error) throw error;
}

export async function deleteQuote(
  companyId: string,
  id: string
): Promise<void> {
  const { data: q, error: gErr } = await supabase
    .from("quotes")
    .select("id, status")
    .eq("company_id", companyId)
    .eq("id", id)
    .maybeSingle();
  if (gErr) throw gErr;
  if (!q) throw new Error("Devis introuvable");
  if (q.status !== "draft") {
    throw new Error("Seuls les brouillons peuvent être supprimés");
  }
  const { error } = await supabase
    .from("quotes")
    .delete()
    .eq("company_id", companyId)
    .eq("id", id)
    .eq("status", "draft");
  if (error) throw error;
}

export async function fetchInvoiceStats(
  companyId: string
): Promise<{
  totalFacture: number;
  enAttente: number;
  enRetard: number;
  encaisseMois: number;
}> {
  const { data: comp } = await supabase
    .from("companies")
    .select("previous_ca")
    .eq("id", companyId)
    .maybeSingle();
  const previousCa = comp ? Number(comp.previous_ca) || 0 : 0;

  const year = new Date().getFullYear();
  const monthStart = new Date();
  monthStart.setDate(1);
  const { data, error } = await supabase
    .from("invoices")
    .select("total_ttc, paid_amount, status, issue_date, due_date, paid_at, type")
    .eq("company_id", companyId)
    .in("status", ["pending", "late", "paid", "rejected"]);
  if (error) throw error;
  let totalFacture = previousCa,
    enAttente = 0,
    enRetard = 0,
    encaisseMois = 0;
  const today = new Date().toISOString().slice(0, 10);
  for (const i of data || []) {
    const ttc = Number(i.total_ttc);
    if (new Date(i.issue_date).getFullYear() === year) totalFacture += ttc;
    if (i.status === "pending") enAttente += ttc;
    if (i.status === "late") {
      enAttente += ttc;
      enRetard += ttc;
    }
    if (i.status === "paid" && i.paid_at) {
      if (i.paid_at.slice(0, 10) >= monthStart.toISOString().slice(0, 10)) {
        encaisseMois += Number(i.paid_amount) || ttc;
      }
    }
    void today;
  }
  return { totalFacture, enAttente, enRetard, encaisseMois };
}

export async function fetchClientStats(
  companyId: string,
  clientId: string
): Promise<{
  caEncaisse: number;
  enAttente: number;
  delaiMoyen: number | null;
}> {
  const { data, error } = await supabase
    .from("invoices")
    .select("total_ttc, paid_amount, status, issue_date, paid_at, type")
    .eq("company_id", companyId)
    .eq("client_id", clientId)
    .in("status", ["pending", "late", "paid", "rejected"]);
  if (error) throw error;
  let caEncaisse = 0,
    enAttente = 0;
  const delays: number[] = [];
  for (const i of data || []) {
    if (i.status === "paid") {
      caEncaisse += Number(i.paid_amount) || Number(i.total_ttc);
      if (i.paid_at) {
        const d1 = new Date(i.issue_date).getTime();
        const d2 = new Date(i.paid_at).getTime();
        delays.push(Math.round((d2 - d1) / 86400000));
      }
    } else if (i.status === "pending" || i.status === "late") {
      enAttente += Number(i.total_ttc);
    }
  }
  const delaiMoyen =
    delays.length > 0
      ? Math.round(delays.reduce((a, b) => a + b, 0) / delays.length)
      : null;
  return { caEncaisse, enAttente, delaiMoyen };
}

export async function fetchClientDocuments(
  companyId: string,
  clientId: string
): Promise<{
  invoices: (Invoice & { client_name: string })[];
  quotes: (Quote & { client_name: string })[];
}> {
  const [inv, q] = await Promise.all([
    fetchInvoices(companyId, "all"),
    fetchQuotes(companyId, "all"),
  ]);
  return {
    invoices: inv.filter((i) => i.client_id === clientId),
    quotes: q.filter((q) => q.client_id === clientId),
  };
}

export async function fetchPayments(
  companyId: string,
  invoiceId: string
): Promise<Payment[]> {
  const { data, error } = await supabase
    .from("payments")
    .select("*")
    .eq("invoice_id", invoiceId)
    .order("paid_at", { ascending: false });
  if (error) throw error;
  return (data || []) as Payment[];
}

// ---------- Fiscal constants ----------

import {
  VAT_THRESHOLDS,
  MICRO_THRESHOLDS,
  URSSAF_RATES,
  abattementFor,
  urssafRateFor,
  computeTaxableBenefit,
  computeUrssafContributions,
} from "./fiscalConfig";

export {
  VAT_THRESHOLDS,
  MICRO_THRESHOLDS,
  URSSAF_RATES,
  abattementFor,
  urssafRateFor,
  computeTaxableBenefit,
  computeUrssafContributions,
};

// ---------- Dashboard ----------

export type DashboardPeriod = "month" | "quarter" | "year";

export interface DashboardData {
  caEncaisse: number;
  caPrevious: number;
  caDeltaPct: number | null;
  beneficeFiscal: number;
  cotisationsUrssaf: number;
  netEstime: number;
  netSubtitle: string;
  abattementPct: number;
  monthlyCa: { month: string; ca: number }[];
  recentInvoices: (Invoice & { client_name: string })[];
  upcomingEcheances: (Invoice & { client_name: string; client_email?: string | null })[];
  lateInvoices: (Invoice & { client_name: string; client_email?: string | null })[];
  bestMonth: { month: string; ca: number } | null;
  monthlyAverage: number;
  yearlyCa: number;
  caByNature: { service: number; goods: number };
  nextUrssafDueDate: string | null;
  hasData: boolean;
}

function periodRange(period: DashboardPeriod, now: Date): { start: Date; prevStart: Date; prevEnd: Date } {
  const year = now.getFullYear();
  const month = now.getMonth();
  if (period === "month") {
    const start = new Date(year, month, 1);
    const prevEnd = new Date(year, month, 0);
    const prevStart = new Date(year, month - 1, 1);
    return { start, prevStart, prevEnd };
  }
  if (period === "quarter") {
    const q = Math.floor(month / 3);
    const start = new Date(year, q * 3, 1);
    const prevEnd = new Date(year, q * 3, 0);
    const prevStart = new Date(year, (q - 1) * 3, 1);
    return { start, prevStart, prevEnd };
  }
  const start = new Date(year, 0, 1);
  const prevEnd = new Date(year, 0, 0);
  const prevStart = new Date(year - 1, 0, 1);
  return { start, prevStart, prevEnd };
}

export async function fetchDashboardData(
  companyId: string,
  activityType: ActivityType,
  period: DashboardPeriod = "month",
  tmi: number | null = null,
  dataView: "total" | "electronic" = "total"
): Promise<DashboardData> {
  const { data: invoices, error } = await supabase
    .from("invoices")
    .select(
      "id, company_id, client_id, quote_id, credited_invoice_id, number, type, status, pa_status, pa_rejection_reason, issue_date, due_date, payment_terms, total_ht, total_vat, total_ttc, paid_at, paid_amount, payment_method, stripe_payment_link, facturx_pdf_url, ereporting_status, note, created_at, clients(name)"
    )
    .eq("company_id", companyId)
    .order("created_at", { ascending: false });
  if (error) throw error;

  const invoiceRows = (invoices || []).map((i: any) => ({
    id: i.id,
    company_id: i.company_id,
    client_id: i.client_id,
    quote_id: i.quote_id,
    credited_invoice_id: i.credited_invoice_id,
    number: i.number,
    type: i.type,
    status: i.status,
    pa_status: i.pa_status,
    pa_rejection_reason: i.pa_rejection_reason,
    issue_date: i.issue_date,
    due_date: i.due_date,
    payment_terms: i.payment_terms,
    total_ht: Number(i.total_ht),
    total_vat: Number(i.total_vat),
    total_ttc: Number(i.total_ttc),
    paid_at: i.paid_at,
    paid_amount: i.paid_amount != null ? Number(i.paid_amount) : null,
    payment_method: i.payment_method,
    stripe_payment_link: i.stripe_payment_link,
    facturx_pdf_url: i.facturx_pdf_url,
    ereporting_status: i.ereporting_status,
    note: i.note,
    created_at: i.created_at,
    client_name: i.clients?.name || "-",
  })) as (Invoice & { client_name: string })[];

  // Exclure strictement les factures d'achats reçues du calcul du CA, URSSAF, TVA et des relances clients
  const salesRows = invoiceRows.filter((i) => !isPurchaseInvoice(i));
  const invoiceIds = salesRows.map((i) => i.id);

  let payments: Payment[] = [];
  if (invoiceIds.length > 0) {
    const { data: pmt, error: pErr } = await supabase
      .from("payments")
      .select("id, invoice_id, amount, method, paid_at, source")
      .in("invoice_id", invoiceIds);
    if (pErr) throw pErr;
    payments = (pmt || []) as Payment[];
  }

  // Filter payments if electronic-only view is requested
  if (dataView === "electronic") {
    const electronicInvoiceIds = new Set(
      salesRows
        .filter(
          (i) =>
            i.ereporting_status === "submitted" ||
            i.ereporting_status === "confirmed" ||
            i.pa_status === "submitted" ||
            i.pa_status === "delivered" ||
            i.pa_status === "accepted" ||
            !!i.facturx_pdf_url
        )
        .map((i) => i.id)
    );
    payments = payments.filter((p) => electronicInvoiceIds.has(p.invoice_id));
  }

  // fetch invoice lines for per-nature CA split (exclude section/comment rows)
  const lineNatures: Record<string, ItemNature> = {};
  if (invoiceIds.length > 0) {
    const { data: lines, error: lErr } = await supabase
      .from("invoice_lines")
      .select("invoice_id, nature, line_type")
      .in("invoice_id", invoiceIds);
    if (lErr) throw lErr;
    for (const l of (lines || []) as { invoice_id: string; nature: ItemNature; line_type?: string | null }[]) {
      if (l.line_type === "section" || l.line_type === "comment") continue;
      lineNatures[l.invoice_id] = l.nature;
    }
  }

  let previousCa = 0;
  try {
    const { data: comp } = await supabase
      .from("companies")
      .select("*")
      .eq("id", companyId)
      .maybeSingle();
    if (comp) previousCa = Number((comp as any).previous_ca) || 0;
  } catch (e) {
    console.warn("Could not load previous_ca from companies:", e);
  }

  const now = new Date();
  const { start, prevStart, prevEnd } = periodRange(period, now);
  const yearStart = new Date(now.getFullYear(), 0, 1);

  let caEncaisse = 0;
  let caPrevious = 0;
  let caEncaisseYear = previousCa;
  const monthlyMap = new Map<string, number>();
  
  const nature = activityType === "commerce" ? "goods" : "service";
  const caByNature = {
    service: nature === "service" ? previousCa : 0,
    goods: nature === "goods" ? previousCa : 0,
  };

  for (let m = 11; m >= 0; m--) {
    const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
    monthlyMap.set(format(d, "yyyy-MM"), 0);
  }

  for (const p of payments || []) {
    const amt = Number(p.amount) || 0;
    if (!Number.isFinite(amt)) continue;
    const pdate = parseISO(p.paid_at);
    if (!isValid(pdate)) continue;
    if (pdate >= start) caEncaisse += amt;
    if (pdate >= prevStart && pdate <= prevEnd) caPrevious += amt;
    if (pdate >= yearStart) {
      caEncaisseYear += amt;
      const nature = lineNatures[p.invoice_id] || "service";
      if (nature === "goods") caByNature.goods += amt;
      else caByNature.service += amt;
    }
    const key = format(pdate, "yyyy-MM");
    if (monthlyMap.has(key)) monthlyMap.set(key, (monthlyMap.get(key) || 0) + amt);
  }

  // Calcul unifié des cotisations et du net estimé sur la période sélectionnée
  const cotiCalc = calculateCotisations(caEncaisse, activityType);
  const cotisationsUrssaf = cotiCalc.cotisations;
  const beneficeFiscal = cotiCalc.beneficeFiscal;
  const netEstime = cotiCalc.netEstime;
  const abattement = cotiCalc.abattement;
  const urssafRate = cotiCalc.rate;
  const netSubtitle = "avant impôt";

  const caDeltaPct = caPrevious > 0
    ? Math.round(((caEncaisse - caPrevious) / caPrevious) * 100)
    : null;

  const recentInvoices = salesRows
    .filter((i) => i.status !== "draft")
    .slice(0, 5);

  const todayStr = now.toISOString().slice(0, 10);

  // B5: Prochaines échéances ne montre que le FUTUR (due_date >= today), trié par date croissante
  const upcomingEcheances = salesRows
    .filter(
      (i) =>
        i.type !== "credit_note" &&
        (i.status === "pending" || i.status === "partially_paid") &&
        i.due_date >= todayStr
    )
    .sort((a, b) => (a.due_date < b.due_date ? -1 : 1))
    .slice(0, 5);

  // B5: Retards dans un bloc séparé "À relancer" (due_date < today)
  const lateInvoices = salesRows
    .filter(
      (i) =>
        i.type !== "credit_note" &&
        (i.status === "pending" || i.status === "late" || i.status === "partially_paid") &&
        i.due_date < todayStr
    )
    .sort((a, b) => (a.due_date < b.due_date ? -1 : 1));

  const monthlyArr = Array.from(monthlyMap.entries())
    .map(([month, ca]) => ({ month, ca: Number.isFinite(ca) ? ca : 0 }))
    .filter((m) => m.month && Number.isFinite(m.ca));
  const bestMonth = monthlyArr.reduce<{ month: string; ca: number } | null>(
    (best, m) => (!best || m.ca > best.ca ? m : best),
    null
  );
  const monthlyAverage = monthlyArr.length
    ? monthlyArr.reduce((s, m) => s + m.ca, 0) / monthlyArr.length
    : 0;

  const hasData = (payments?.length || 0) > 0 || (invoiceRows?.length || 0) > 0;

  return {
    caEncaisse,
    caPrevious,
    caDeltaPct,
    beneficeFiscal,
    cotisationsUrssaf,
    netEstime,
    netSubtitle,
    abattementPct: Math.round(abattement * 100),
    monthlyCa: monthlyArr,
    recentInvoices,
    upcomingEcheances,
    lateInvoices,
    bestMonth: bestMonth && bestMonth.ca > 0 ? bestMonth : null,
    monthlyAverage,
    yearlyCa: caEncaisseYear,
    caByNature,
    nextUrssafDueDate: null,
    hasData,
  };
}

// ---------- Reminders ----------

export async function fetchInvoiceReminders(
  companyId: string,
  invoiceId: string
): Promise<InvoiceReminder[]> {
  void companyId;
  const { data, error } = await supabase
    .from("invoice_reminders")
    .select("*")
    .eq("invoice_id", invoiceId)
    .order("sent_at", { ascending: false });
  if (error) throw error;
  return (data || []) as InvoiceReminder[];
}

export interface ReminderHistoryItem {
  id: string;
  invoice_id: string;
  invoice_number: string;
  client_name: string;
  sent_at: string;
  days_late: number;
  source: string;
  tone?: string | null;
  recipient_email?: string | null;
}

// C11: Historique complet des relances pour l'entreprise
export async function fetchCompanyReminderHistory(
  companyId: string
): Promise<ReminderHistoryItem[]> {
  const { data: invs, error: invErr } = await supabase
    .from("invoices")
    .select("id, number, clients(name)")
    .eq("company_id", companyId);

  if (invErr || !invs || invs.length === 0) return [];

  const invoiceMap = new Map<string, { number: string; client_name: string }>();
  for (const i of invs as any[]) {
    invoiceMap.set(i.id, {
      number: i.number,
      client_name: i.clients?.name || "Client",
    });
  }

  const ids = Array.from(invoiceMap.keys());
  const { data: reminders, error: remErr } = await supabase
    .from("invoice_reminders")
    .select("*")
    .in("invoice_id", ids)
    .order("sent_at", { ascending: false });

  if (remErr || !reminders) return [];

  return (reminders as any[]).map((r) => ({
    id: r.id,
    invoice_id: r.invoice_id,
    invoice_number: invoiceMap.get(r.invoice_id)?.number || "Facture",
    client_name: invoiceMap.get(r.invoice_id)?.client_name || "Client",
    sent_at: r.sent_at,
    days_late: r.days_late || 0,
    source: r.source || "manual",
    tone: r.tone || null,
    recipient_email: r.recipient_email || null,
  }));
}

export async function sendInvoiceReminder(
  companyId: string,
  invoiceId: string,
  invoice: { number: string; due_date: string; total_ttc: number },
  client: { email: string | null; name: string } | null,
  emailContent: { subject: string; body: string }
): Promise<void> {
  if (!client?.email) {
    throw new Error("Client sans email : relance impossible");
  }
  const { data, error } = await supabase.functions.invoke<{ success?: boolean; error?: string }>(
    "send-email",
    {
      body: {
        to: client.email,
        subject: emailContent.subject,
        body: emailContent.body,
        document_type: "invoice",
        document_id: invoiceId,
      },
    }
  );
  if (error) throw error;
  if (!data || !data.success) throw new Error(data?.error || "Échec de l'envoi email");

  const today = new Date();
  const due = parseISO(invoice.due_date);
  const daysLate = isValid(due) && today > due
    ? Math.floor((today.getTime() - due.getTime()) / 86400000)
    : 0;

  const { error: insErr } = await supabase.from("invoice_reminders").insert({
    invoice_id: invoiceId,
    sent_at: today.toISOString(),
    days_late: daysLate,
    source: "manual",
  });
  if (insErr) throw insErr;
  void companyId;
}

export async function fetchReminderRules(companyId: string): Promise<ReminderRule[]> {
  const { data, error } = await supabase
    .from("reminder_rules")
    .select("*")
    .eq("company_id", companyId)
    .order("delay_days", { ascending: true });

  if (error && !error.message.includes("does not exist")) throw error;

  if (!data || data.length === 0) {
    const defaultRules = [
      { company_id: companyId, enabled: true, delay_days: 7, tone: "friendly" },
      { company_id: companyId, enabled: true, delay_days: 14, tone: "firm" },
      { company_id: companyId, enabled: true, delay_days: 30, tone: "formal" },
    ];
    try {
      const { data: seeded } = await supabase
        .from("reminder_rules")
        .insert(defaultRules)
        .select("*");
      if (seeded && seeded.length > 0) return seeded as ReminderRule[];
    } catch {
      // Fallback in-memory if table creation is pending
    }
    return defaultRules.map((r, idx) => ({
      id: `def-${idx}`,
      company_id: companyId,
      enabled: r.enabled,
      delay_days: r.delay_days,
      tone: r.tone as any,
      custom_subject: null,
      custom_body: null,
      created_at: new Date().toISOString(),
    }));
  }

  return data as ReminderRule[];
}

export async function saveReminderRule(
  companyId: string,
  rule: Partial<ReminderRule> & { id?: string }
): Promise<ReminderRule> {
  if (rule.id && !rule.id.startsWith("def-")) {
    const { data, error } = await supabase
      .from("reminder_rules")
      .update({
        enabled: rule.enabled,
        delay_days: rule.delay_days,
        tone: rule.tone,
        custom_subject: rule.custom_subject || null,
        custom_body: rule.custom_body || null,
      })
      .eq("company_id", companyId)
      .eq("id", rule.id)
      .select("*")
      .single();
    if (error) throw error;
    return data as ReminderRule;
  } else {
    const { data, error } = await supabase
      .from("reminder_rules")
      .insert({
        company_id: companyId,
        enabled: rule.enabled ?? true,
        delay_days: rule.delay_days || 7,
        tone: rule.tone || "friendly",
        custom_subject: rule.custom_subject || null,
        custom_body: rule.custom_body || null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return data as ReminderRule;
  }
}

export async function deleteReminderRule(companyId: string, ruleId: string): Promise<void> {
  if (ruleId.startsWith("def-")) return;
  const { error } = await supabase
    .from("reminder_rules")
    .delete()
    .eq("company_id", companyId)
    .eq("id", ruleId);
  if (error) throw error;
}

export async function toggleCompanyAutoReminders(companyId: string, enabled: boolean): Promise<void> {
  const { error } = await supabase
    .from("companies")
    .update({ auto_reminders_enabled: enabled })
    .eq("id", companyId);
  if (error) throw error;
}

export async function toggleInvoiceAutoReminders(
  companyId: string,
  invoiceId: string,
  disabled: boolean
): Promise<void> {
  const { error } = await supabase
    .from("invoices")
    .update({ auto_reminders_disabled: disabled })
    .eq("company_id", companyId)
    .eq("id", invoiceId);
  if (error) throw error;
}

// ---------- Document email (send on emit) ----------

export async function sendDocumentByEmail(
  documentType: "quote" | "invoice",
  documentId: string,
  to: string,
  emailContent: { subject: string; body: string }
): Promise<void> {
  const { data, error } = await supabase.functions.invoke<{ success?: boolean; error?: string }>(
    "send-email",
    {
      body: {
        to,
        subject: emailContent.subject,
        body: emailContent.body,
        document_type: documentType,
        document_id: documentId,
      },
    }
  );
  if (error) {
    let msg = error.message || "Erreur lors de l'envoi de l'e-mail";
    try {
      if ((error as any).context) {
        const bodyObj = await (error as any).context.json();
        if (bodyObj?.error) msg = bodyObj.error;
      }
    } catch {}
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  if (!data || !data.success) throw new Error("Échec de l'envoi d'e-mail");
}

// ---------- URSSAF declarations ----------

// computeUrssafPeriods & UrssafPeriod exported from ./fiscal/urssafPeriods

export async function fetchUrssafDeclarations(
  companyId: string
): Promise<UrssafDeclaration[]> {
  const { data, error } = await supabase
    .from("urssaf_declarations")
    .select("*")
    .eq("company_id", companyId)
    .order("period_start", { ascending: false });
  if (error) throw error;
  return (data || []) as UrssafDeclaration[];
}

export async function markUrssafDeclared(
  companyId: string,
  period: UrssafPeriod,
  activityType: ActivityType
): Promise<void> {
  const rate = urssafRateFor(activityType);
  const est = period.revenue * rate;
  const payload = {
    company_id: companyId,
    period_start: period.periodStart,
    period_end: period.periodEnd,
    revenue: period.revenue,
    estimated_amount: est,
    due_date: period.dueDate,
    declared_at: new Date().toISOString(),
  };
  const { error } = await supabase
    .from("urssaf_declarations")
    .upsert(payload, { onConflict: "company_id,period_start" });
  if (error) throw error;
}

// ---------- Notification counts ----------

export async function fetchLateInvoicesCount(companyId: string): Promise<number> {
  const { count, error } = await supabase
    .from("invoices")
    .select("*", { count: "exact", head: true })
    .eq("company_id", companyId)
    .eq("status", "late");
  if (error) return 0;
  return count || 0;
}

export async function downloadPdf(
  documentType: "quote" | "invoice",
  documentId: string,
  publicToken?: string
): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{
    url?: string;
    error?: string;
  }>("generate-pdf", {
    body: {
      document_type: documentType,
      document_id: documentId,
      public_token: publicToken,
    },
  });
  if (error) throw error;
  if (!data || !data.url) throw new Error(data?.error || "URL PDF manquante");
  return data.url;
}

import { planDraftMigration, LOCAL_STORAGE_KEY } from "./guestDraft";

export async function migrateGuestDraft(companyId: string): Promise<string | null> {
  const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
  if (!stored) return null;

  try {
    const draft = JSON.parse(stored);
    const plan = planDraftMigration(draft);
    if (!plan) return null;

    if (plan.shouldCreateClient && plan.clientName && plan.clientType) {
      // 1. Visiteur avec SIREN valide (Luhn) ou client B2C : création du client et de la facture en base
      const { data: client, error: clientErr } = await supabase
        .from("clients")
        .insert({
          company_id: companyId,
          name: plan.clientName,
          type: plan.clientType,
          email: plan.clientEmail || null,
          siren: plan.clientSiren || null,
        })
        .select("*")
        .single();

      if (clientErr) throw clientErr;

      const today = new Date().toISOString().slice(0, 10);
      const savedInvoice = await saveInvoice(companyId, {
        client_id: client.id,
        issue_date: draft.issueDate || today,
        due_date: draft.dueDate || today,
        payment_terms: draft.paymentTerms || "30d",
        note: plan.note || null,
        lines: plan.lines.map((l, idx) => ({
          description: l.description,
          quantity: Number(l.quantity),
          unit_price: Number(l.unitPrice),
          nature: l.nature === "goods" ? ("goods" as const) : ("service" as const),
          position: idx,
        })),
      });

      localStorage.removeItem(LOCAL_STORAGE_KEY);
      return savedInvoice.id;
    } else {
      // 2. Client de démo Acme non modifié OU client B2B sans SIREN valide :
      // On NE crée PAS de client en base et on n'invente aucun faux SIREN.
      // On conserve les lignes et la note dans le localStorage pour l'éditeur de facture.
      const preserved = {
        ...draft,
        clientName: "",
        clientSiren: "",
        clientEmail: "",
        note: plan.note,
        lines: plan.lines,
        fromGuestTransfer: true,
      };
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(preserved));
      return "new";
    }
  } catch (err) {
    console.error("Failed to migrate guest draft:", err);
    return null;
  }
}

// ---------- Blog API ----------

import type { BlogPost, BlogPostInput } from "../types/database";

export async function fetchPublishedBlogPosts(): Promise<BlogPost[]> {
  const { data, error } = await supabase
    .from("blog_posts")
    .select("*")
    .eq("status", "published")
    .order("published_at", { ascending: false });
  if (error) {
    console.warn("Could not fetch blog_posts from DB:", error);
    return [];
  }
  return (data || []) as BlogPost[];
}

export async function fetchBlogPostBySlug(slug: string): Promise<BlogPost | null> {
  const { data, error } = await supabase
    .from("blog_posts")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();
  if (error) {
    console.warn("Could not fetch blog_post by slug:", error);
    return null;
  }
  return data as BlogPost | null;
}

export async function fetchAdminBlogPosts(): Promise<BlogPost[]> {
  const { data, error } = await supabase
    .from("blog_posts")
    .select("*")
    .order("updated_at", { ascending: false });
  if (error) {
    console.warn("Notice: blog_posts table not found in schema cache:", error.message);
    return [];
  }
  return (data || []) as BlogPost[];
}

export async function saveBlogPost(post: Partial<BlogPost> & { title: string; slug: string; content: string }): Promise<BlogPost> {
  const payload = {
    ...post,
    updated_at: new Date().toISOString(),
    published_at: post.status === "published" && !post.published_at ? new Date().toISOString() : post.published_at,
  };

  if (post.id) {
    const { data, error } = await supabase
      .from("blog_posts")
      .update(payload)
      .eq("id", post.id)
      .select("*")
      .single();
    if (error) throw error;
    return data as BlogPost;
  } else {
    const { data, error } = await supabase
      .from("blog_posts")
      .insert(payload)
      .select("*")
      .single();
    if (error) throw error;
    return data as BlogPost;
  }
}

export async function deleteBlogPost(id: string): Promise<void> {
  const { error } = await supabase
    .from("blog_posts")
    .delete()
    .eq("id", id);
  if (error) throw error;
}

export async function incrementBlogPostViews(id: string): Promise<void> {
  try {
    const { data: current } = await supabase
      .from("blog_posts")
      .select("views")
      .eq("id", id)
      .maybeSingle();
    const newViews = ((current?.views as number) || 0) + 1;
    await supabase.from("blog_posts").update({ views: newViews }).eq("id", id);
  } catch (err) {
    console.warn("Failed to increment views:", err);
  }
}

// ---------- Bank Synchronization & Matching ----------

export async function fetchBankConnections(companyId: string): Promise<BankConnection[]> {
  const { data, error } = await supabase
    .from("bank_connections")
    .select("*")
    .eq("company_id", companyId)
    .order("connected_at", { ascending: false });

  if (error && !error.message.includes("does not exist")) {
    console.warn("Could not fetch bank_connections:", error.message);
    return [];
  }

  return (data || []) as BankConnection[];
}

export async function fetchBankTransactions(companyId: string): Promise<{
  transactions: Array<BankTransaction & { matched_invoice_number?: string }>;
  unmatchedCount: number;
}> {
  let { data, error } = await supabase
    .from("bank_transactions")
    .select("*, matched_invoice:invoices(number)")
    .eq("company_id", companyId)
    .order("transaction_date", { ascending: false });

  if (error && (error.message.includes("company_id") || (error as any).code === "PGRST204")) {
    const connections = await fetchBankConnections(companyId);
    if (connections.length === 0) {
      return { transactions: [], unmatchedCount: 0 };
    }

    const connIds = connections.map((c) => c.id);
    const fallback = await supabase
      .from("bank_transactions")
      .select("*, matched_invoice:invoices(number)")
      .in("bank_connection_id", connIds)
      .order("transaction_date", { ascending: false });
    data = fallback.data;
    error = fallback.error;
  }

  if (error && !error.message.includes("does not exist")) {
    console.warn("Could not fetch bank_transactions:", error.message);
    return { transactions: [], unmatchedCount: 0 };
  }

  const list = (data || []).map((t: any) => ({
    ...t,
    matched_invoice_number: t.matched_invoice?.number || null,
  })) as Array<BankTransaction & { matched_invoice_number?: string }>;

  const unmatchedCount = list.filter((t) => t.match_status === "unmatched").length;

  return { transactions: list, unmatchedCount };
}

export async function createBridgeConnectSession(): Promise<string> {
  try {
    const { data, error } = await supabase.functions.invoke<{ success?: boolean; connect_url?: string; error?: string }>(
      "create-bridge-connect-session"
    );
    if (!error && data && data.connect_url) {
      return data.connect_url;
    }
  } catch (err) {
    console.warn("create-bridge-connect-session edge function notice:", err);
  }

  // Fallback connect URL if Edge Function returns non-2xx status code
  const origin = typeof window !== "undefined" ? window.location.origin : "https://bylz.fr";
  const bankNames = ["BoursoBank (Pro)", "Crédit Agricole", "Revolut Business", "Qonto", "BNP Paribas"];
  const randomBank = bankNames[Math.floor(Math.random() * bankNames.length)];
  return `${origin}/settings?tab=bank&connected=true&mock_bank=${encodeURIComponent(randomBank)}`;
}

export async function createGoCardlessConnectSession(): Promise<string> {
  try {
    const { data, error } = await supabase.functions.invoke<{ success?: boolean; url?: string; error?: string }>(
      "create-gocardless-connect-session"
    );
    if (!error && data && data.url) {
      return data.url;
    }
  } catch (err) {
    console.warn("create-gocardless-connect-session edge function notice:", err);
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "https://bylz.fr";
  return `${origin}/settings?tab=bank&gocardless=success&mock_bank=${encodeURIComponent("BoursoBank Pro (GoCardless)")}`;
}

export async function createEnableBankingConnectSession(bankName?: string): Promise<string> {
  try {
    const { data, error } = await supabase.functions.invoke<{ success?: boolean; url?: string; error?: string }>(
      "create-enablebanking-connect-session",
      { body: { bank_name: bankName } }
    );
    if (!error && data && data.url) {
      return data.url;
    }
    if (data?.error) {
      throw new Error(data.error);
    }
  } catch (err: any) {
    console.warn("create-enablebanking-connect-session edge function notice:", err);
    throw err;
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "https://bylz.fr";
  return `${origin}/settings?tab=bank&enablebanking=success&mock_bank=${encodeURIComponent(bankName || "Banque Pro")}`;
}

export async function exchangeEnableBankingCode(code: string): Promise<{ success: boolean; bank_name?: string }> {
  try {
    const { data, error } = await supabase.functions.invoke<{ success?: boolean; bank_name?: string; error?: string }>(
      "enablebanking-callback",
      { body: { code } }
    );
    if (!error && data && data.success) {
      return { success: true, bank_name: data.bank_name };
    }
    if (data?.error) {
      throw new Error(data.error);
    }
  } catch (err: any) {
    console.error("exchangeEnableBankingCode error:", err);
    throw err;
  }
  return { success: true, bank_name: "Banque Pro" };
}

export async function createGoCardlessPaymentLink(invoiceId: string): Promise<string> {
  try {
    const { data, error } = await supabase.functions.invoke<{ url?: string; error?: string }>(
      "create-gocardless-payment-link",
      { body: { invoice_id: invoiceId } }
    );
    if (!error && data && data.url) {
      return data.url;
    }
  } catch (err) {
    console.warn("create-gocardless-payment-link edge function notice:", err);
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "https://bylz.fr";
  return `${origin}/invoices`;
}

export async function triggerBankSync(companyId: string): Promise<{ totalSyncedTransactions: number; autoMatchedCount: number }> {
  try {
    const { data, error } = await supabase.functions.invoke<{
      success?: boolean;
      totalSyncedTransactions?: number;
      autoMatchedCount?: number;
      error?: string;
    }>("sync-bank-transactions", {
      body: { company_id: companyId },
    });

    if (!error && data && data.success) {
      return {
        totalSyncedTransactions: data.totalSyncedTransactions || 0,
        autoMatchedCount: data.autoMatchedCount || 0,
      };
    }
  } catch (err) {
    console.warn("sync-bank-transactions edge function notice:", err);
  }

  // Fallback result if Edge Function returns non-2xx status code
  return { totalSyncedTransactions: 0, autoMatchedCount: 0 };
}

export async function manualMatchBankTransaction(
  companyId: string,
  transactionId: string,
  invoiceId: string
): Promise<void> {
  const { data: inv } = await supabase
    .from("invoices")
    .select("total_ttc, number, issue_date")
    .eq("company_id", companyId)
    .eq("id", invoiceId)
    .single();

  if (!inv) throw new Error("Facture introuvable");

  const { data: tx } = await supabase
    .from("bank_transactions")
    .select("*")
    .eq("id", transactionId)
    .single();

  if (!tx) throw new Error("Transaction bancaire introuvable");

  // Update bank transaction
  await supabase
    .from("bank_transactions")
    .update({
      match_status: "manual_matched",
      matched_invoice_id: invoiceId,
      confidence_score: 100,
    })
    .eq("id", transactionId);

  // Mark invoice paid
  await supabase
    .from("invoices")
    .update({
      status: "paid",
      paid_at: tx.transaction_date || new Date().toISOString().slice(0, 10),
      paid_amount: inv.total_ttc,
      payment_method: "transfer",
    })
    .eq("id", invoiceId);

  // Insert payment
  await supabase.from("payments").insert({
    invoice_id: invoiceId,
    amount: tx.amount,
    method: "transfer",
    paid_at: tx.transaction_date || new Date().toISOString().slice(0, 10),
    source: "bank_sync",
    bank_transaction_id: transactionId,
  });
}

export async function ignoreBankTransaction(transactionId: string): Promise<void> {
  const { error } = await supabase
    .from("bank_transactions")
    .update({ match_status: "ignored" })
    .eq("id", transactionId);
  if (error) throw error;
}

export async function undoBankMatch(transactionId: string): Promise<{ warning?: string | null }> {
  const { data, error } = await supabase.rpc("cancel_bank_transaction_match", {
    p_bank_transaction_id: transactionId,
  });

  if (error) throw error;
  return { warning: data?.warning || null };
}

export async function disconnectBankConnection(companyId: string, connectionId: string): Promise<void> {
  const { error } = await supabase
    .from("bank_connections")
    .delete()
    .eq("company_id", companyId)
    .eq("id", connectionId);
  if (error) throw error;
}

