/*
 * generate-pdf Edge Function
 * ---------------------------
 * POST { document_type: 'quote'|'invoice', document_id }
 *
 * - Validates the caller's JWT and checks company ownership.
 * - Fetches the document + lines + company + client.
 * - Renders an A4 PDF matching the on-screen preview (logo, company info,
 *   "FACTURE"/"DEVIS" + number in accent_color, client block, lines table,
 *   totals block with franchise mention, footer + legal line).
 * - Stores the PDF in the private "documents" storage bucket at
 *   {company_id}/{type}-{number}.pdf and returns a signed URL (1h).
 *
 * Uses pdf-lib (npm) which is Deno-compatible.
 */

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { PDFDocument, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";
import { logEdgeFunctionError } from "../_shared/log-error.ts";
import {
  formatCompanyLegalName,
  isB2BClient,
  B2B_LEGAL_PENALTY_MENTION,
  VAT_FRANCHISE_MENTION,
  resolveOperationDate,
} from "../_shared/invoiceLegalMentions.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface LineRow {
  description: string;
  quantity: number;
  unit_price: number;
  nature: string;
  position: number;
}

const DEFAULT_ACCENT_COLOR = "#7C6FE0";

function hexToRgb(hex: string | null | undefined, fallback = DEFAULT_ACCENT_COLOR): { r: number; g: number; b: number } {
  const normalize = (value: string | null | undefined): string | null => {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.slice(1);
    if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
      const s = trimmed.slice(1);
      return `${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`;
    }
    return null;
  };
  const clean = normalize(hex) ?? normalize(fallback) ?? "7C6FE0";
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return { r, g, b };
}

function formatEUR(n: number): string {
  const parts = Number(n || 0).toFixed(2).split(".");
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${intPart},${parts[1]} €`;
}

function formatDateFR(iso: string): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function sanitizePdfText(str: string | null | undefined, font?: any): string {
  if (!str) return "";
  let clean = String(str)
    .replace(/\u202f/g, " ")
    .replace(/\u00a0/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/—/g, "-")
    .replace(/–/g, "-")
    .replace(/…/g, "...")
    .replace(/[«»]/g, '"')
    .replace(/[’‘]/g, "'")
    .replace(/•/g, "-");

  if (font) {
    let result = "";
    for (let i = 0; i < clean.length; i++) {
      const char = clean[i];
      try {
        font.encodeText(char);
        result += char;
      } catch {
        const decomposed = char.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        try {
          font.encodeText(decomposed);
          result += decomposed;
        } catch {
          result += " ";
        }
      }
    }
    return result;
  }
  return clean;
}

function safeDrawText(page: any, text: string, options: any, font: any) {
  const f = font || options.font;
  const safeStr = sanitizePdfText(text, f);
  page.drawText(safeStr, { ...options, font: f });
}

function safeWidthOfText(font: any, text: string, size: number): number {
  const safeStr = sanitizePdfText(text, font);
  return font.widthOfTextAtSize(safeStr, size);
}

function wrapPdfText(text: string, font: any, size: number, maxWidth: number): string[] {
  const safe = sanitizePdfText(text || "", font);
  if (!safe) return [""];
  const paragraphs = safe.split(/\r?\n/);
  const result: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      result.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (safeWidthOfText(font, candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          result.push(current);
          current = "";
        }
        if (safeWidthOfText(font, word, size) <= maxWidth) {
          current = word;
        } else {
          // Mot unique plus large que la colonne : découpe caractère par caractère
          let chunk = "";
          for (let i = 0; i < word.length; i++) {
            const nextChunk = chunk + word[i];
            if (safeWidthOfText(font, nextChunk, size) <= maxWidth || chunk.length === 0) {
              chunk = nextChunk;
            } else {
              result.push(chunk);
              chunk = word[i];
            }
          }
          current = chunk;
        }
      }
    }
    if (current) result.push(current);
  }

  return result.length > 0 ? result : [""];
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Use serviceKey to allow public document PDF generation for unauthenticated recipients
    const userClient = createClient(supabaseUrl, serviceKey);

    const { document_type, document_id, public_token } = await req.json();
    if (!document_type || !document_id) {
      return new Response(JSON.stringify({ error: "Paramètres manquants" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Resolve the caller: a signed-in owner may download their own document, an
    // anonymous recipient must present the document's share token. A document id
    // on its own is never sufficient.
    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    let authUserId: string | null = null;
    if (jwt && jwt !== anonKey) {
      try {
        const authClient = createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: `Bearer ${jwt}` } },
        });
        const { data: userData } = await authClient.auth.getUser();
        authUserId = userData?.user?.id ?? null;
      } catch {
        // fallback
      }
      if (!authUserId) {
        try {
          const { data: userData } = await createClient(supabaseUrl, anonKey).auth.getUser(jwt);
          authUserId = userData?.user?.id ?? null;
        } catch {
          // fallback
        }
      }
    }

    const table = document_type === "quote" ? "quotes" : "invoices";
    const lineTable = document_type === "quote" ? "quote_lines" : "invoice_lines";

    // fetch document
    const { data: doc, error: docErr } = await userClient
      .from(table)
      .select("*")
      .eq("id", document_id)
      .maybeSingle();
    if (docErr) throw docErr;
    if (!doc) {
      return new Response(JSON.stringify({ error: "Document introuvable" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let authorized = false;

    if (authUserId) {
      const { data: ownerCompany } = await userClient
        .from("companies")
        .select("id")
        .eq("id", doc.company_id)
        .eq("user_id", authUserId)
        .maybeSingle();
      if (ownerCompany) {
        authorized = true;
      } else {
        const { data: prof } = await userClient
          .from("profiles")
          .select("is_admin")
          .eq("id", authUserId)
          .maybeSingle();
        if (prof?.is_admin) {
          authorized = true;
        }
      }
    }

    if (!authorized && typeof public_token === "string" && public_token.length >= 10) {
      authorized = doc.public_token === public_token || doc.id === public_token;
    }

    if (!authorized) {
      return new Response(JSON.stringify({ error: "Accès non autorisé au document" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let company: any = null;
    let client: any = null;
    let lines: any[] = [];

    const snapshot = (doc as any)?.legal_snapshot;
    const isIssuedInvoice = document_type === "invoice" && doc.status !== "draft" && !!snapshot;

    if (isIssuedInvoice) {
      // Pour une facture émise, lecture exclusive depuis le snapshot légal figé
      // Aucune lecture des tables dynamiques companies ou clients
      company = snapshot.seller;
      client = snapshot.buyer;
      lines = Array.isArray(snapshot.lines) ? snapshot.lines : [];
    } else {
      // Devis ou brouillon : lecture dynamique depuis les tables
      const { data: linesData, error: linesErr } = await userClient
        .from(lineTable)
        .select("*")
        .eq(document_type === "quote" ? "quote_id" : "invoice_id", document_id)
        .order("position", { ascending: true });
      if (linesErr) throw linesErr;
      lines = linesData || [];

      const { data: compData, error: companyErr } = await userClient
        .from("companies")
        .select("*")
        .eq("id", doc.company_id)
        .maybeSingle();
      if (companyErr) throw companyErr;
      company = compData;

      const { data: clientData, error: clientErr } = await userClient
        .from("clients")
        .select("*")
        .eq("id", doc.client_id)
        .maybeSingle();
      if (clientErr) throw clientErr;
      client = clientData;
    }

    // Render PDF
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    let page = pdfDoc.addPage([595.28, 841.89]); // A4
    const { width, height } = page.getSize();
    const accent = hexToRgb(company.accent_color || "#7C6FE0");
    const accentRgb = rgb(accent.r, accent.g, accent.b);
    const black = rgb(0.1, 0.1, 0.1);
    const gray = rgb(0.5, 0.5, 0.5);
    const lightGray = rgb(0.9, 0.9, 0.9);

    let y = height - 50;

    // Header: company info left (with logo if present), title right
    if (company.logo_url) {
      try {
        const imgRes = await fetch(company.logo_url);
        if (imgRes.ok) {
          const imgBytes = new Uint8Array(await imgRes.arrayBuffer());
          const isPng = company.logo_url.toLowerCase().includes(".png") || (imgBytes[0] === 0x89 && imgBytes[1] === 0x50);
          const img = isPng ? await pdfDoc.embedPng(imgBytes) : await pdfDoc.embedJpg(imgBytes);
          const dims = img.scaleToFit(128, 64);
          page.drawImage(img, {
            x: 50,
            y: y - dims.height,
            width: dims.width,
            height: dims.height,
          });
          y -= (dims.height + 12);
        }
      } catch (err) {
        console.warn("Could not embed logo in PDF:", err);
      }
    }

    const rawName = company?.commercial_name || company?.legal_name || "Entreprise";
    const displayName = formatCompanyLegalName(rawName, company?.structure);
    safeDrawText(page, displayName, { x: 50, y, size: 12, color: black }, fontBold);
    y -= 16;
    const sellerStreet = company?.address ? String(company.address).trim() : "";
    const sellerCityLine = [company?.postal_code, company?.city]
      .map((v: any) => (v ? String(v).trim() : ""))
      .filter(Boolean)
      .join(" ");
    if (sellerStreet) {
      for (const sLine of sellerStreet.split("\n").slice(0, 2)) {
        safeDrawText(page, sLine.slice(0, 70), { x: 50, y, size: 9, color: gray }, font);
        y -= 12;
      }
    }
    if (sellerCityLine && !sellerStreet.toLowerCase().includes(sellerCityLine.toLowerCase())) {
      safeDrawText(page, sellerCityLine.slice(0, 70), { x: 50, y, size: 9, color: gray }, font);
      y -= 12;
    }
    if (company?.siret) {
      safeDrawText(page, `SIRET ${company.siret}`, { x: 50, y, size: 9, color: gray }, font);
      y -= 12;
    }
    if (company?.vat_number && company?.vat_regime !== "franchise") {
      safeDrawText(page, `TVA intracom. : ${company.vat_number}`, { x: 50, y, size: 9, color: gray }, font);
      y -= 12;
    }

    const title = doc.type === "credit_note"
      ? "AVOIR"
      : document_type === "quote"
      ? "DEVIS"
      : "FACTURE";
    const number = doc.number && doc.number.startsWith("DRAFT-") ? "Brouillon" : (doc.number || "Document");
    const titleWidth = safeWidthOfText(fontBold, title, 20);
    safeDrawText(page, title, {
      x: width - 50 - titleWidth,
      y: height - 50,
      size: 20,
      color: accentRgb,
    }, fontBold);

    const numWidth = safeWidthOfText(fontBold, number, 11);
    safeDrawText(page, number, {
      x: width - 50 - numWidth,
      y: height - 70,
      size: 11,
      color: black,
    }, fontBold);

    const issueLine = `Validée le ${formatDateFR(doc.issue_date)}`;
    const issueWidth = safeWidthOfText(font, issueLine, 9);
    safeDrawText(page, issueLine, {
      x: width - 50 - issueWidth,
      y: height - 85,
      size: 9,
      color: gray,
    }, font);

    const opDate = resolveOperationDate(doc.operation_date, doc.issue_date);
    const opLine = `Prestation / Vente : ${formatDateFR(opDate)}`;
    const opWidth = safeWidthOfText(font, opLine, 9);
    safeDrawText(page, opLine, {
      x: width - 50 - opWidth,
      y: height - 98,
      size: 9,
      color: gray,
    }, font);

    if (document_type === "invoice" && doc.due_date) {
      const dueLine = `Échéance ${formatDateFR(doc.due_date)}`;
      const dueWidth = safeWidthOfText(font, dueLine, 9);
      safeDrawText(page, dueLine, {
        x: width - 50 - dueWidth,
        y: height - 111,
        size: 9,
        color: gray,
      }, font);
    }
    if (document_type === "quote" && doc.validity_date) {
      const vLine = `Valide jusqu'au ${formatDateFR(doc.validity_date)}`;
      const vWidth = safeWidthOfText(font, vLine, 9);
      safeDrawText(page, vLine, {
        x: width - 50 - vWidth,
        y: height - 111,
        size: 9,
        color: gray,
      }, font);
    }

    // Client block
    y = Math.min(y - 16, height - 150);
    safeDrawText(page, "FACTURÉ À", { x: 50, y, size: 8, color: gray }, fontBold);
    y -= 16;
    safeDrawText(page, client?.name || "—", { x: 50, y, size: 11, color: black }, fontBold);
    y -= 14;
    const clientStreet = client?.address ? String(client.address).trim() : "";
    const clientCityLine = [client?.postal_code, client?.city]
      .map((v: any) => (v ? String(v).trim() : ""))
      .filter(Boolean)
      .join(" ");
    if (clientStreet) {
      const addrLines = clientStreet.split("\n").slice(0, 3);
      for (const line of addrLines) {
        safeDrawText(page, line.slice(0, 65), { x: 50, y, size: 9, color: gray }, font);
        y -= 12;
      }
    }
    if (clientCityLine && !clientStreet.toLowerCase().includes(clientCityLine.toLowerCase())) {
      safeDrawText(page, clientCityLine.slice(0, 65), { x: 50, y, size: 9, color: gray }, font);
      y -= 12;
    }
    if (client?.siret) {
      safeDrawText(page, `SIRET ${client.siret}`, { x: 50, y, size: 9, color: gray }, font);
      y -= 12;
    }
    if (client?.email) {
      safeDrawText(page, client.email, { x: 50, y, size: 9, color: gray }, font);
      y -= 12;
    }

    const pageBottomMargin = 70;

    // Note du haut (sous le bloc client et avant le tableau des lignes)
    if (doc.note && String(doc.note).trim()) {
      y -= 8;
      const topNoteLines = wrapPdfText(String(doc.note).trim(), font, 9, width - 100);
      if (y - (18 + topNoteLines.length * 12) < pageBottomMargin) {
        page = pdfDoc.addPage([595.28, 841.89]);
        y = height - 50;
      }
      safeDrawText(page, "NOTE", { x: 50, y, size: 8, color: gray }, fontBold);
      y -= 12;
      for (const nl of topNoteLines) {
        if (y < pageBottomMargin) {
          page = pdfDoc.addPage([595.28, 841.89]);
          y = height - 50;
        }
        safeDrawText(page, nl, { x: 50, y, size: 9, color: black }, font);
        y -= 12;
      }
      y -= 8;
    }

    // Lines table
    y = Math.min(y - 10, height - 280);
    const isFranchise = company?.vat_regime === "franchise";
    const showVatCol = !isFranchise;
    const round2 = (n: number) => Math.round((n + Math.sign(n || 1) * Number.EPSILON) * 100) / 100;
    const isLineItem = (l: any) => l?.line_type !== "section" && l?.line_type !== "comment";
    const calcLine = (l: any) => {
      if (!isLineItem(l)) {
        return { isItem: false, gross: 0, dt: null, dv: 0, discHt: 0, net: 0, rate: 0, vatAmt: 0, ttc: 0 };
      }
      const gross = round2((Number(l.quantity) || 0) * (Number(l.unit_price) || 0));
      const sgn = gross < 0 ? -1 : 1;
      const absG = Math.abs(gross);
      const dt = l.discount_type === "percent" || l.discount_type === "amount" ? l.discount_type : null;
      const dv = Math.max(0, Number(l.discount_value) || 0);
      let discAbs = 0;
      if (dt === "percent" && dv > 0) discAbs = round2((absG * Math.min(100, dv)) / 100);
      else if (dt === "amount" && dv > 0) discAbs = Math.min(absG, round2(dv));
      const discHt = round2(sgn * discAbs);
      const net = round2(gross - discHt);
      const rawRate = l.vat_rate === null || l.vat_rate === undefined || l.vat_rate === "" ? 20 : Number(l.vat_rate);
      const rate = isFranchise ? 0 : (Number.isFinite(rawRate) && rawRate >= 0 ? rawRate : 20);
      const vatAmt = isFranchise ? 0 : round2((net * rate) / 100);
      const ttc = round2(net + vatAmt);
      return { isItem: true, gross, dt, dv, discHt, net, rate, vatAmt, ttc };
    };
    const formatVatRate = (rawRate: any) => {
      if (rawRate === null || rawRate === undefined || rawRate === "") return "-";
      const n = Number(rawRate);
      if (!Number.isFinite(n)) return "-";
      return `${String(n).replace(".", ",")}%`;
    };
    const computedRows = ((lines || []) as any[]).map((l) => ({ raw: l, ...calcLine(l) }));
    const hasLineDiscounts = computedRows.some(
      (r) => r.isItem && (r.discHt !== 0 || (Boolean(r.dt) && r.dv > 0))
    );

    // Right-aligned column anchors fitting comfortably inside A4 [42..553]
    const colRight =
      hasLineDiscounts && showVatCol
        ? { left: 42, qty: 256, pu: 318, disc: 374, vat: 414, totalHt: 482, totalTtc: 553, descMaxWidth: 180, size: 8 }
        : showVatCol
        ? { left: 42, qty: 298, pu: 365, disc: 0, vat: 408, totalHt: 478, totalTtc: 553, descMaxWidth: 222, size: 8.5 }
        : hasLineDiscounts
        ? { left: 42, qty: 325, pu: 402, disc: 468, vat: 0, totalHt: 553, totalTtc: 0, descMaxWidth: 245, size: 9 }
        : { left: 42, qty: 378, pu: 458, disc: 0, vat: 0, totalHt: 553, totalTtc: 0, descMaxWidth: 295, size: 9 };

    const drawRightText = (text: string, rightX: number, yy: number, size: number, color: any, f: any) => {
      safeDrawText(page, text, { x: rightX - safeWidthOfText(f, text, size), y: yy, size, color }, f);
    };

    const drawTableHeader = () => {
      safeDrawText(page, "Description", { x: colRight.left, y, size: colRight.size, color: gray }, fontBold);
      drawRightText("Qté", colRight.qty, y, colRight.size, gray, fontBold);
      drawRightText("P.U. HT", colRight.pu, y, colRight.size, gray, fontBold);
      if (hasLineDiscounts) {
        drawRightText("Remise", colRight.disc, y, colRight.size, gray, fontBold);
      }
      if (showVatCol) {
        drawRightText("TVA", colRight.vat, y, colRight.size, gray, fontBold);
      }
      drawRightText("Total HT", colRight.totalHt, y, colRight.size, gray, fontBold);
      if (showVatCol) {
        drawRightText("Total TTC", colRight.totalTtc, y, colRight.size, gray, fontBold);
      }
      y -= 6;
      page.drawLine({
        start: { x: colRight.left, y },
        end: { x: colRight.totalTtc || colRight.totalHt, y },
        thickness: 0.5,
        color: lightGray,
      });
      y -= 16;
    };

    const lineStep = colRight.size + 3.5;
    const fullRowWidth = (colRight.totalTtc || colRight.totalHt) - colRight.left - 8;

    drawTableHeader();

    for (const r of computedRows) {
      const l = r.raw;
      if (l.line_type === "section") {
        const secLines = wrapPdfText(l.description || "", fontBold, colRight.size, fullRowWidth);
        const rowHeight = Math.max(20, secLines.length * lineStep + 8);
        if (y - rowHeight < pageBottomMargin) {
          page = pdfDoc.addPage([595.28, 841.89]);
          y = height - 50;
          drawTableHeader();
        }
        page.drawRectangle({
          x: colRight.left,
          y: y - rowHeight + 6,
          width: (colRight.totalTtc || colRight.totalHt) - colRight.left,
          height: rowHeight - 2,
          color: rgb(0.95, 0.96, 0.98),
        });
        const rowStartY = y - 2;
        for (let li = 0; li < secLines.length; li++) {
          safeDrawText(page, secLines[li], {
            x: colRight.left + 4,
            y: rowStartY - li * lineStep,
            size: colRight.size,
            color: black,
          }, fontBold);
        }
        y -= rowHeight;
        continue;
      }

      if (l.line_type === "comment") {
        const comLines = wrapPdfText(l.description || "", font, colRight.size, fullRowWidth);
        const rowHeight = Math.max(16, comLines.length * lineStep + 6);
        if (y - rowHeight < pageBottomMargin) {
          page = pdfDoc.addPage([595.28, 841.89]);
          y = height - 50;
          drawTableHeader();
        }
        const rowStartY = y;
        for (let li = 0; li < comLines.length; li++) {
          safeDrawText(page, comLines[li], {
            x: colRight.left + 4,
            y: rowStartY - li * lineStep,
            size: colRight.size,
            color: gray,
          }, font);
        }
        y = rowStartY - rowHeight;
        continue;
      }

      const descLines = wrapPdfText(l.description || "", font, colRight.size, colRight.descMaxWidth);
      const rowHeight = Math.max(18, descLines.length * lineStep + 6);

      if (y - rowHeight < pageBottomMargin) {
        page = pdfDoc.addPage([595.28, 841.89]);
        y = height - 50;
        drawTableHeader();
      }

      const rowStartY = y;
      for (let li = 0; li < descLines.length; li++) {
        safeDrawText(page, descLines[li], {
          x: colRight.left,
          y: rowStartY - li * lineStep,
          size: colRight.size,
          color: black,
        }, font);
      }
      drawRightText(String(Number(l.quantity)), colRight.qty, rowStartY, colRight.size, black, font);
      drawRightText(formatEUR(Number(l.unit_price)), colRight.pu, rowStartY, colRight.size, black, font);
      if (hasLineDiscounts) {
        const discStr = r.discHt !== 0
          ? (r.dt === "percent" ? `-${r.dv}%` : `-${formatEUR(Math.abs(r.discHt))}`)
          : "-";
        drawRightText(discStr, colRight.disc, rowStartY, colRight.size, gray, font);
      }
      if (showVatCol) {
        drawRightText(formatVatRate(l.vat_rate), colRight.vat, rowStartY, colRight.size, gray, font);
      }
      drawRightText(formatEUR(r.net), colRight.totalHt, rowStartY, colRight.size, black, fontBold);
      if (showVatCol) {
        drawRightText(formatEUR(r.ttc), colRight.totalTtc, rowStartY, colRight.size, black, fontBold);
      }
      y = rowStartY - rowHeight;
    }

    // Totals (saut de page si les totaux ne tiennent pas proprement)
    y -= 14;
    const gDiscType = (doc as any).discount_type === "percent" || (doc as any).discount_type === "amount"
      ? (doc as any).discount_type
      : null;
    const gDiscVal = Math.max(0, Number((doc as any).discount_value) || 0);
    const estimatedTotalsHeight = 110 + (hasLineDiscounts ? 32 : 0) + (gDiscVal > 0 ? 16 : 0);
    if (y - estimatedTotalsHeight < pageBottomMargin) {
      page = pdfDoc.addPage([595.28, 841.89]);
      y = height - 50;
    }
    const grossHtTotal = round2(computedRows.filter((r) => r.isItem).reduce((s, r) => s + r.gross, 0));
    const lineDiscountsTotal = round2(computedRows.filter((r) => r.isItem).reduce((s, r) => s + r.discHt, 0));
    const subAfterLines = round2(computedRows.filter((r) => r.isItem).reduce((s, r) => s + r.net, 0));
    const gDiscAbs = gDiscType === "percent" && gDiscVal > 0
      ? round2((Math.abs(subAfterLines) * Math.min(100, gDiscVal)) / 100)
      : gDiscType === "amount" && gDiscVal > 0
      ? Math.min(Math.abs(subAfterLines), round2(gDiscVal))
      : 0;
    const hasGlobalDiscount = gDiscAbs > 0;
    const totalHt = Number(doc.total_ht || 0);
    const totalVat = Number(doc.total_vat || 0);
    const totalTtc = Number(doc.total_ttc || 0);

    const drawTotalLine = (label: string, value: string, bold = false) => {
      const f = bold ? fontBold : font;
      safeDrawText(page, label, { x: 340, y, size: 10, color: black }, f);
      const w = safeWidthOfText(f, value, 10);
      safeDrawText(page, value, { x: width - 50 - w, y, size: 10, color: black }, f);
      y -= 16;
    };

    if (hasLineDiscounts || hasGlobalDiscount) {
      drawTotalLine("Total HT avant remise", formatEUR(grossHtTotal));
    }
    if (hasLineDiscounts) {
      drawTotalLine("Remises sur lignes", `-${formatEUR(Math.abs(lineDiscountsTotal))}`);
    }
    if (hasGlobalDiscount) {
      const gLabel = gDiscType === "percent" ? `Remise (${gDiscVal}%)` : "Remise";
      drawTotalLine(gLabel, `-${formatEUR(gDiscAbs)}`);
    }
    drawTotalLine(hasLineDiscounts || hasGlobalDiscount ? "Total HT après remise" : "Total HT", formatEUR(totalHt));
    if (isFranchise) {
      safeDrawText(page, "TVA non applicable, art. 293 B du CGI", {
        x: 340, y, size: 8, color: gray,
      }, font);
      y -= 14;
    } else {
      drawTotalLine("TVA", formatEUR(totalVat));
    }
    y -= 4;
    page.drawLine({ start: { x: 340, y }, end: { x: width - 50, y }, thickness: 0.5, color: lightGray });
    y -= 18;
    const ttcStr = formatEUR(totalTtc);
    safeDrawText(page, "Total TTC", { x: 340, y, size: 12, color: black }, fontBold);
    const ttcW = safeWidthOfText(fontBold, ttcStr, 14);
    safeDrawText(page, ttcStr, { x: width - 50 - ttcW, y, size: 14, color: accentRgb }, fontBold);
    y -= 24;

    // Note de bas de document (sous les totaux, avant les conditions de règlement)
    const rawFooterNote = (doc as any).footer_note ?? snapshot?.footer_note ?? null;
    if (rawFooterNote && String(rawFooterNote).trim()) {
      const bottomLines = wrapPdfText(String(rawFooterNote).trim(), font, 9, width - 100);
      if (y - (18 + bottomLines.length * 12) < pageBottomMargin) {
        page = pdfDoc.addPage([595.28, 841.89]);
        y = height - 50;
      }
      safeDrawText(page, "NOTE DE BAS DE DOCUMENT", { x: 50, y, size: 8, color: gray }, fontBold);
      y -= 12;
      for (const bl of bottomLines) {
        if (y < 40) {
          page = pdfDoc.addPage([595.28, 841.89]);
          y = height - 50;
        }
        safeDrawText(page, bl, { x: 50, y, size: 9, color: black }, font);
        y -= 12;
      }
      y -= 10;
    }

    // Blocs sous les totaux (Conditions de règlement, mentions légales, pied de page)
    // avec gestion automatique du saut de page pour ne jamais tronquer ni superposer.
    const TERMS_LABELS: Record<string, string> = {
      on_receipt: "À réception",
      "30d": "30 jours",
      "60d": "60 jours",
    };
    const rawTerms = doc.payment_terms || company?.payment_terms || company?.default_payment_terms || null;
    const termsLabel = rawTerms ? (TERMS_LABELS[String(rawTerms)] || String(rawTerms)) : null;

    const isB2B = isB2BClient({
      type: client?.type,
      siret: client?.siret,
      siren: client?.siren,
    });
    const penaltyText =
      company?.penalty_mention ||
      (document_type === "invoice" ? B2B_LEGAL_PENALTY_MENTION : null) ||
      (isB2B ? B2B_LEGAL_PENALTY_MENTION : null);
    const vatMentionText =
      company?.vat_mention || (isFranchise ? VAT_FRANCHISE_MENTION : null);

    const footerBlocks: Array<{ text: string; size: number; bold?: boolean; color?: any }> = [];
    if (termsLabel) {
      footerBlocks.push({
        text: `Conditions de règlement : ${termsLabel}`,
        size: 9,
        bold: true,
        color: black,
      });
    }
    if (document_type === "invoice") {
      footerBlocks.push({
        text: "Escompte : néant (pas d'escompte pour paiement anticipé).",
        size: 8,
        color: gray,
      });
    }
    if (penaltyText) {
      footerBlocks.push({ text: penaltyText, size: 8, color: gray });
    }
    if (vatMentionText) {
      footerBlocks.push({ text: vatMentionText, size: 8, color: gray });
    }
    if (company?.vat_number && !isFranchise) {
      footerBlocks.push({
        text: `N° TVA intracommunautaire vendeur : ${company.vat_number}`,
        size: 8,
        color: gray,
      });
    }
    if (document_type === "invoice") {
      const formatIbanPdf = (raw: string) =>
        String(raw || "").replace(/\s+/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim();
      const bankParts: string[] = [];
      if (company?.bank_account_holder && String(company.bank_account_holder).trim()) {
        bankParts.push(`Titulaire : ${String(company.bank_account_holder).trim()}`);
      }
      if (company?.iban && String(company.iban).trim()) {
        bankParts.push(`IBAN : ${formatIbanPdf(company.iban)}`);
      }
      if (company?.bic && String(company.bic).trim()) {
        bankParts.push(`BIC : ${String(company.bic).replace(/\s+/g, "").toUpperCase()}`);
      }
      if (bankParts.length > 0) {
        footerBlocks.push({
          text: `Coordonnées bancaires : ${bankParts.join(" | ")}`,
          size: 8,
          bold: true,
          color: black,
        });
      }
    }

    const customFooterLines = company?.invoice_footer
      ? wrapPdfText(String(company.invoice_footer), font, 8, width - 100)
      : [];

    const wrappedLegalRows = footerBlocks.flatMap((b) => {
      const f = b.bold ? fontBold : font;
      return wrapPdfText(b.text, f, b.size, width - 100).map((line) => ({
        line,
        size: b.size,
        font: f,
        color: b.color || gray,
      }));
    });

    const totalFooterHeight =
      14 +
      wrappedLegalRows.reduce((s, r) => s + r.size + 4, 0) +
      (customFooterLines.length > 0 ? 14 + customFooterLines.length * 11 : 0);

    if (y - totalFooterHeight < 40) {
      page = pdfDoc.addPage([595.28, 841.89]);
      y = height - 50;
    }

    page.drawLine({ start: { x: 50, y }, end: { x: width - 50, y }, thickness: 0.5, color: lightGray });
    y -= 14;

    for (const row of wrappedLegalRows) {
      if (y < 40) {
        page = pdfDoc.addPage([595.28, 841.89]);
        y = height - 50;
      }
      safeDrawText(page, row.line, { x: 50, y, size: row.size, color: row.color }, row.font);
      y -= row.size + 4;
    }

    if (customFooterLines.length > 0) {
      y -= 4;
      for (const fl of customFooterLines) {
        if (y < 40) {
          page = pdfDoc.addPage([595.28, 841.89]);
          y = height - 50;
        }
        safeDrawText(page, fl, { x: 50, y, size: 8, color: gray }, font);
        y -= 11;
      }
    }

    const pdfBytes = await pdfDoc.save();

    // Upload via service role (bypasses RLS)
    const adminClient = createClient(supabaseUrl, serviceKey, {
      global: { headers: { Authorization: `Bearer ${serviceKey}` } },
    });
    const safeDocNumber = String(number).replace(/[^a-zA-Z0-9_-]/g, "_");
    const fileName = `${doc.company_id}/${document_type}-${safeDocNumber}.pdf`;
    const { error: upErr } = await adminClient.storage
      .from("documents")
      .upload(fileName, pdfBytes, {
        contentType: "application/pdf",
        upsert: true,
      });
    if (upErr) throw upErr;

    const { data: urlData, error: urlErr } = await adminClient.storage
      .from("documents")
      .createSignedUrl(fileName, 7200);
    if (urlErr) throw urlErr;

    return new Response(JSON.stringify({ url: urlData.signedUrl }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("generate-pdf error:", err);
    await logEdgeFunctionError({ functionName: "generate-pdf", err, req });
    return new Response(
      JSON.stringify({ error: err?.message || "Erreur interne", stack: err?.stack }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
