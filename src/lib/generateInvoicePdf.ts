import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import {
  formatCompanyLegalName,
  isB2BClient,
  B2B_LEGAL_PENALTY_MENTION,
  resolveOperationDate,
  stripDuplicateVatMentionFromFooter,
  type LegalStructure,
} from "./invoiceLegalMentions.ts";
import { computeDocumentTotals, normalizeLineType, isItemLine, type DiscountType } from "./pricing.ts";
import { formatIban } from "./onboarding.ts";

export interface InvoicePdfConfig {
  companyName: string;
  companyStructure?: LegalStructure;
  isEI?: boolean;
  siret?: string;
  address?: string;
  postalCode?: string | null;
  city?: string | null;
  iban?: string | null;
  bic?: string | null;
  bankAccountHolder?: string | null;
  clientName: string;
  clientType?: "b2b" | "b2c";
  clientAddress?: string;
  clientPostalCode?: string | null;
  clientCity?: string | null;
  clientSiret?: string;
  clientSiren?: string;
  isB2B?: boolean;
  invoiceNumber: string;
  issueDate: string;
  operationDate?: string;
  dueDate?: string;
  lines: Array<{
    lineType?: "item" | "section" | "comment";
    description: string;
    quantity: number;
    unitPrice: number;
    vatRate?: number;
    discountType?: DiscountType;
    discountValue?: number | null;
  }>;
  globalDiscountType?: DiscountType;
  globalDiscountValue?: number | null;
  vatRegime: "franchise" | "vat20" | "vat10";
  vatNumber?: string | null;
  paymentTerms?: "on_receipt" | "30d" | "60d" | string | null;
  documentType?: "invoice" | "quote";
  accentColor: string;
  note?: string | null;
  footerNote?: string | null;
  footerNotes?: string;
  logoDataUrl?: string;
}

export const DEFAULT_ACCENT_COLOR = "#7C6FE0";

export function hexToRgb(
  hex: string | null | undefined,
  fallback = DEFAULT_ACCENT_COLOR
): { r: number; g: number; b: number } {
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
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
  })
    .format(n)
    .replace(/[\u202f\u00a0]/g, " ");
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

export function wrapPdfText(
  text: string,
  measureWidth: (s: string) => number,
  maxWidth: number
): string[] {
  const safe = String(text || "").replace(/[\u202f\u00a0]/g, " ");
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
      if (measureWidth(candidate) <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          result.push(current);
          current = "";
        }
        if (measureWidth(word) <= maxWidth) {
          current = word;
        } else {
          let chunk = "";
          for (let i = 0; i < word.length; i++) {
            const nextChunk = chunk + word[i];
            if (measureWidth(nextChunk) <= maxWidth || chunk.length === 0) {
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

export async function generateInvoicePdfBytes(cfg: InvoicePdfConfig): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  let page = pdfDoc.addPage([595.28, 841.89]); // A4
  const { width, height } = page.getSize();

  const accent = hexToRgb(cfg.accentColor);
  const accentRgb = rgb(accent.r, accent.g, accent.b);
  const black = rgb(0.1, 0.1, 0.1);
  const gray = rgb(0.45, 0.45, 0.45);
  const lightGray = rgb(0.88, 0.88, 0.88);

  let y = height - 50;

  // Draw Logo if provided (Data URL)
  if (cfg.logoDataUrl && cfg.logoDataUrl.startsWith("data:image")) {
    try {
      const isPng = cfg.logoDataUrl.includes("image/png");
      const base64Data = cfg.logoDataUrl.split(",")[1];
      const binaryString = atob(base64Data);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      const img = isPng ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
      const dims = img.scaleToFit(144, 72);
      page.drawImage(img, {
        x: 50,
        y: y - dims.height,
        width: dims.width,
        height: dims.height,
      });
      y -= (dims.height + 12);
    } catch (e) {
      console.warn("Logo embed error in client PDF:", e);
    }
  }

  // Header: Company details (Left)
  const displayName = formatCompanyLegalName(
    cfg.companyName,
    cfg.companyStructure ?? (cfg.isEI !== false ? "micro" : "autre")
  );

  page.drawText(displayName, {
    x: 50,
    y,
    size: 13,
    font: fontBold,
    color: black,
  });
  y -= 16;

  const sellerStreet = cfg.address ? String(cfg.address).trim() : "";
  const sellerCityLine = [cfg.postalCode, cfg.city]
    .map((v) => (v ? String(v).trim() : ""))
    .filter(Boolean)
    .join(" ");
  if (sellerStreet) {
    for (const sLine of sellerStreet.split("\n").slice(0, 2)) {
      page.drawText(sLine.slice(0, 70), { x: 50, y, size: 9, font, color: gray });
      y -= 12;
    }
  }
  if (sellerCityLine && !sellerStreet.toLowerCase().includes(sellerCityLine.toLowerCase())) {
    page.drawText(sellerCityLine.slice(0, 70), { x: 50, y, size: 9, font, color: gray });
    y -= 12;
  }

  if (cfg.siret) {
    page.drawText(`SIRET ${cfg.siret}`, { x: 50, y, size: 9, font, color: gray });
    y -= 12;
  }
  if (cfg.vatNumber && cfg.vatRegime !== "franchise") {
    page.drawText(`TVA intracom. : ${cfg.vatNumber}`, { x: 50, y, size: 9, font, color: gray });
    y -= 12;
  }

  // Header: FACTURE / DEVIS title & Number (Right)
  const docType = cfg.documentType || "invoice";
  const title = docType === "quote" ? "DEVIS" : "FACTURE";
  const titleWidth = fontBold.widthOfTextAtSize(title, 22);
  page.drawText(title, {
    x: width - 50 - titleWidth,
    y: height - 50,
    size: 22,
    font: fontBold,
    color: accentRgb,
  });

  const num = cfg.invoiceNumber || "FAC-2026-001";
  const numWidth = fontBold.widthOfTextAtSize(num, 11);
  page.drawText(num, {
    x: width - 50 - numWidth,
    y: height - 72,
    size: 11,
    font: fontBold,
    color: black,
  });

  const issueLine = `Validée le ${formatDateFR(cfg.issueDate || new Date().toISOString())}`;
  const issueWidth = font.widthOfTextAtSize(issueLine, 9);
  page.drawText(issueLine, {
    x: width - 50 - issueWidth,
    y: height - 88,
    size: 9,
    font,
    color: gray,
  });

  const opDate = resolveOperationDate(cfg.operationDate, cfg.issueDate);
  const opLine = `Prestation / Vente : ${formatDateFR(opDate)}`;
  const opWidth = font.widthOfTextAtSize(opLine, 9);
  page.drawText(opLine, {
    x: width - 50 - opWidth,
    y: height - 101,
    size: 9,
    font,
    color: gray,
  });

  if (cfg.dueDate) {
    const dueLabel = docType === "quote" ? "Valide jusqu'au" : "Échéance";
    const dueLine = `${dueLabel} : ${formatDateFR(cfg.dueDate)}`;
    const dueWidth = font.widthOfTextAtSize(dueLine, 9);
    page.drawText(dueLine, {
      x: width - 50 - dueWidth,
      y: height - 114,
      size: 9,
      font,
      color: gray,
    });
  }

  // Client block
  y = Math.min(y - 16, height - 150);
  page.drawText(docType === "quote" ? "CLIENT" : "FACTURÉ À", { x: 50, y, size: 8, font: fontBold, color: gray });
  y -= 15;
  page.drawText(cfg.clientName || "Nom du Client", { x: 50, y, size: 11, font: fontBold, color: black });
  y -= 14;

  const clientStreet = cfg.clientAddress ? String(cfg.clientAddress).trim() : "";
  const clientCityLine = [cfg.clientPostalCode, cfg.clientCity]
    .map((v) => (v ? String(v).trim() : ""))
    .filter(Boolean)
    .join(" ");
  if (clientStreet) {
    for (const cLine of clientStreet.split("\n").slice(0, 3)) {
      page.drawText(cLine.slice(0, 65), { x: 50, y, size: 9, font, color: gray });
      y -= 12;
    }
  }
  if (clientCityLine && !clientStreet.toLowerCase().includes(clientCityLine.toLowerCase())) {
    page.drawText(clientCityLine.slice(0, 65), { x: 50, y, size: 9, font, color: gray });
    y -= 12;
  }

  if (cfg.clientSiret) {
    page.drawText(`SIRET ${cfg.clientSiret}`, { x: 50, y, size: 9, font, color: gray });
    y -= 12;
  }

  const pageBottomMargin = 70;

  // Note du haut (sous le bloc client et avant le tableau des lignes)
  if (cfg.note && cfg.note.trim()) {
    y -= 8;
    const noteWrapped = wrapPdfText(cfg.note.trim(), (s) => font.widthOfTextAtSize(s, 9), width - 100);
    if (y - (16 + noteWrapped.length * 12) < pageBottomMargin) {
      page = pdfDoc.addPage([595.28, 841.89]);
      y = height - 50;
    }
    page.drawText("NOTE", { x: 50, y, size: 8, font: fontBold, color: gray });
    y -= 12;
    for (const nl of noteWrapped) {
      if (y < pageBottomMargin) {
        page = pdfDoc.addPage([595.28, 841.89]);
        y = height - 50;
      }
      page.drawText(nl, { x: 50, y, size: 9, font, color: black });
      y -= 12;
    }
    y -= 8;
  }

  // Lines table
  const isFranchise = cfg.vatRegime === "franchise";
  const defaultVatRate = cfg.vatRegime === "vat20" ? 20 : cfg.vatRegime === "vat10" ? 10 : 0;
  const showVatCol = !isFranchise;
  const pricingVatRegime = isFranchise ? "franchise" : "vat";

  const computedTotals = computeDocumentTotals(
    cfg.lines.map((l) => ({
      line_type: normalizeLineType(l.lineType),
      quantity: Number(l.quantity) || 0,
      unit_price: Number(l.unitPrice) || 0,
      vat_rate: l.vatRate !== undefined ? l.vatRate : defaultVatRate,
      discount_type: l.discountType ?? null,
      discount_value: Number(l.discountValue) || 0,
    })),
    pricingVatRegime,
    {
      discount_type: cfg.globalDiscountType ?? null,
      discount_value: Number(cfg.globalDiscountValue) || 0,
    }
  );
  const hasLineDiscounts = cfg.lines.some(
    (l, idx) =>
      isItemLine({ line_type: l.lineType }) &&
      (computedTotals.lines[idx]?.discount_ht !== 0 ||
        (Boolean(l.discountType) && (Number(l.discountValue) || 0) > 0))
  );
  const hasGlobalDiscount = computedTotals.global_discount_ht !== 0;

  y = Math.min(y - 10, height - 250);
  const colRight =
    hasLineDiscounts && showVatCol
      ? { left: 42, qty: 256, pu: 318, disc: 374, vat: 414, totalHt: 482, totalTtc: 553, descMaxWidth: 180, size: 8 }
      : showVatCol
      ? { left: 42, qty: 298, pu: 365, disc: 0, vat: 408, totalHt: 478, totalTtc: 553, descMaxWidth: 222, size: 8.5 }
      : hasLineDiscounts
      ? { left: 42, qty: 325, pu: 402, disc: 468, vat: 0, totalHt: 553, totalTtc: 0, descMaxWidth: 245, size: 9 }
      : { left: 42, qty: 378, pu: 458, disc: 0, vat: 0, totalHt: 553, totalTtc: 0, descMaxWidth: 295, size: 9 };

  const drawRight = (text: string, rightX: number, yy: number, f = font, color = black, size = colRight.size) => {
    page.drawText(text, { x: rightX - f.widthOfTextAtSize(text, size), y: yy, size, font: f, color });
  };

  const drawTableHeader = () => {
    page.drawText("Description", { x: colRight.left, y, size: colRight.size, font: fontBold, color: gray });
    drawRight("Qté", colRight.qty, y, fontBold, gray);
    drawRight("P.U. HT", colRight.pu, y, fontBold, gray);
    if (hasLineDiscounts) {
      drawRight("Remise", colRight.disc, y, fontBold, gray);
    }
    if (showVatCol) {
      drawRight("TVA", colRight.vat, y, fontBold, gray);
    }
    drawRight("Total HT", colRight.totalHt, y, fontBold, gray);
    if (showVatCol) {
      drawRight("Total TTC", colRight.totalTtc, y, fontBold, gray);
    }
    y -= 6;
    page.drawLine({ start: { x: colRight.left, y }, end: { x: colRight.totalTtc || colRight.totalHt, y }, thickness: 0.5, color: lightGray });
    y -= 16;
  };

  const lineStep = colRight.size + 3.5;
  const fullRowWidth = (colRight.totalTtc || colRight.totalHt) - colRight.left - 8;

  drawTableHeader();

  for (let idx = 0; idx < cfg.lines.length; idx++) {
    const l = cfg.lines[idx];
    const lineType = normalizeLineType(l.lineType);

    if (lineType === "section") {
      const secLines = wrapPdfText(l.description || "", (s) => fontBold.widthOfTextAtSize(s, colRight.size), fullRowWidth);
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
        page.drawText(secLines[li], {
          x: colRight.left + 4,
          y: rowStartY - li * lineStep,
          size: colRight.size,
          font: fontBold,
          color: black,
        });
      }
      y -= rowHeight;
      continue;
    }

    if (lineType === "comment") {
      const comLines = wrapPdfText(l.description || "", (s) => font.widthOfTextAtSize(s, colRight.size), fullRowWidth);
      const rowHeight = Math.max(16, comLines.length * lineStep + 6);
      if (y - rowHeight < pageBottomMargin) {
        page = pdfDoc.addPage([595.28, 841.89]);
        y = height - 50;
        drawTableHeader();
      }
      const rowStartY = y;
      for (let li = 0; li < comLines.length; li++) {
        page.drawText(comLines[li], {
          x: colRight.left + 4,
          y: rowStartY - li * lineStep,
          size: colRight.size,
          font,
          color: gray,
        });
      }
      y = rowStartY - rowHeight;
      continue;
    }

    const cLine = computedTotals.lines[idx];
    const descLines = wrapPdfText(
      l.description || "Prestation",
      (s) => font.widthOfTextAtSize(s, colRight.size),
      colRight.descMaxWidth
    );
    const rowHeight = Math.max(18, descLines.length * lineStep + 6);

    if (y - rowHeight < pageBottomMargin) {
      page = pdfDoc.addPage([595.28, 841.89]);
      y = height - 50;
      drawTableHeader();
    }

    const rowStartY = y;
    for (let li = 0; li < descLines.length; li++) {
      page.drawText(descLines[li], {
        x: colRight.left,
        y: rowStartY - li * lineStep,
        size: colRight.size,
        font,
        color: black,
      });
    }
    drawRight(String(Number(l.quantity) || 0), colRight.qty, rowStartY, font, black);
    drawRight(formatEUR(Number(l.unitPrice) || 0), colRight.pu, rowStartY, font, black);
    if (hasLineDiscounts) {
      const discStr =
        cLine.discount_ht !== 0
          ? cLine.discount_type === "percent"
            ? `-${cLine.discount_value}%`
            : `-${formatEUR(Math.abs(cLine.discount_ht))}`
          : "-";
      drawRight(discStr, colRight.disc, rowStartY, font, gray);
    }
    if (showVatCol) {
      drawRight(`${String(cLine.vat_rate).replace(".", ",")}%`, colRight.vat, rowStartY, font, gray);
    }
    drawRight(formatEUR(cLine.net_ht), colRight.totalHt, rowStartY, fontBold, black);
    if (showVatCol) {
      drawRight(formatEUR(cLine.net_ttc), colRight.totalTtc, rowStartY, fontBold, black);
    }
    y = rowStartY - rowHeight;
  }

  // Totals (saut de page si risque de débordement)
  y -= 16;
  const estTotalsH = 110 + (hasLineDiscounts ? 32 : 0) + (hasGlobalDiscount ? 16 : 0);
  if (y - estTotalsH < pageBottomMargin) {
    page = pdfDoc.addPage([595.28, 841.89]);
    y = height - 50;
  }
  const totalHt = computedTotals.total_ht;
  const totalVat = computedTotals.total_vat;
  const totalTtc = computedTotals.total_ttc;

  const drawTotalLine = (label: string, value: string, bold = false) => {
    const f = bold ? fontBold : font;
    page.drawText(label, { x: 340, y, size: 10, font: f, color: black });
    const w = f.widthOfTextAtSize(value, 10);
    page.drawText(value, { x: width - 50 - w, y, size: 10, font: f, color: black });
    y -= 16;
  };

  if (hasLineDiscounts || hasGlobalDiscount) {
    drawTotalLine("Total HT avant remise", formatEUR(computedTotals.gross_ht));
  }
  if (hasLineDiscounts) {
    drawTotalLine("Remises sur lignes", `-${formatEUR(Math.abs(computedTotals.line_discounts_ht))}`);
  }
  if (hasGlobalDiscount) {
    const remLabel =
      computedTotals.global_discount_type === "percent"
        ? `Remise (${computedTotals.global_discount_value}%)`
        : "Remise";
    drawTotalLine(remLabel, `-${formatEUR(Math.abs(computedTotals.global_discount_ht))}`);
  }
  drawTotalLine(hasLineDiscounts || hasGlobalDiscount ? "Total HT après remise" : "Total HT", formatEUR(totalHt));
  if (isFranchise) {
    drawTotalLine("TVA (0 %)", formatEUR(0));
  } else {
    drawTotalLine("TVA", formatEUR(totalVat));
  }

  page.drawLine({ start: { x: 340, y }, end: { x: width - 50, y }, thickness: 0.5, color: lightGray });
  y -= 6;
  const ttcStr = formatEUR(totalTtc);
  page.drawText("Total TTC (Net à payer)", { x: 340, y, size: 11, font: fontBold, color: black });
  const ttcW = fontBold.widthOfTextAtSize(ttcStr, 13);
  page.drawText(ttcStr, { x: width - 50 - ttcW, y, size: 13, font: fontBold, color: accentRgb });
  if (isFranchise) {
    y -= 14;
    page.drawText("TVA non applicable, art. 293 B du CGI", {
      x: 340, y, size: 8, font, color: gray,
    });
  }
  y -= 20;

  // Note de bas de document (sous les totaux, avant les conditions de règlement)
  if (cfg.footerNote && cfg.footerNote.trim()) {
    const bottomWrapped = wrapPdfText(cfg.footerNote.trim(), (s) => font.widthOfTextAtSize(s, 9), width - 100);
    if (y - (18 + bottomWrapped.length * 12) < pageBottomMargin) {
      page = pdfDoc.addPage([595.28, 841.89]);
      y = height - 50;
    }
    page.drawText("NOTE DE BAS DE DOCUMENT", { x: 50, y, size: 8, font: fontBold, color: gray });
    y -= 12;
    for (const bl of bottomWrapped) {
      if (y < 40) {
        page = pdfDoc.addPage([595.28, 841.89]);
        y = height - 50;
      }
      page.drawText(bl, { x: 50, y, size: 9, font, color: black });
      y -= 12;
    }
    y -= 10;
  }

  // Footer, Conditions de règlement, Mentions légales & Coordonnées bancaires (avec saut de page automatique)
  const isB2B = isB2BClient({
    type: cfg.clientType,
    siret: cfg.clientSiret,
    siren: cfg.clientSiren,
    isB2B: cfg.isB2B,
  });
  const TERMS_LABELS: Record<string, string> = {
    on_receipt: "À réception",
    "30d": "30 jours",
    "60d": "60 jours",
  };
  const termsLabel = cfg.paymentTerms
    ? (TERMS_LABELS[String(cfg.paymentTerms)] || String(cfg.paymentTerms))
    : "30 jours";

  const legalBlocks: Array<{ text: string; size: number; bold?: boolean; color: any }> = [
    { text: `Conditions de règlement : ${termsLabel}`, size: 9, bold: true, color: black },
  ];
  if (docType === "invoice") {
    legalBlocks.push({
      text: "Escompte : néant (pas d'escompte pour paiement anticipé).",
      size: 8,
      color: gray,
    });
    legalBlocks.push({ text: B2B_LEGAL_PENALTY_MENTION, size: 8, color: gray });
  } else if (isB2B) {
    legalBlocks.push({ text: B2B_LEGAL_PENALTY_MENTION, size: 8, color: gray });
  }
  if (cfg.vatNumber && !isFranchise) {
    legalBlocks.push({
      text: `N° TVA intracommunautaire vendeur : ${cfg.vatNumber}`,
      size: 8,
      color: gray,
    });
  }

  // Coordonnées bancaires (en bas des factures si renseignées)
  const bankParts: string[] = [];
  if (docType === "invoice") {
    if (cfg.bankAccountHolder && cfg.bankAccountHolder.trim()) {
      bankParts.push(`Titulaire : ${cfg.bankAccountHolder.trim()}`);
    }
    if (cfg.iban && cfg.iban.trim()) {
      bankParts.push(`IBAN : ${formatIban(cfg.iban)}`);
    }
    if (cfg.bic && cfg.bic.trim()) {
      bankParts.push(`BIC : ${cfg.bic.replace(/\s+/g, "").toUpperCase()}`);
    }
    if (bankParts.length > 0) {
      legalBlocks.push({
        text: `Coordonnées bancaires : ${bankParts.join(" | ")}`,
        size: 8,
        bold: true,
        color: black,
      });
    }
  }

  const cleanedFooter = stripDuplicateVatMentionFromFooter(cfg.footerNotes, isFranchise);
  const wrappedFooterLines = cleanedFooter
    ? wrapPdfText(cleanedFooter, (s) => font.widthOfTextAtSize(s, 8), width - 100)
    : [];
  const wrappedLegalRows = legalBlocks.flatMap((b) => {
    const f = b.bold ? fontBold : font;
    return wrapPdfText(b.text, (s) => f.widthOfTextAtSize(s, b.size), width - 100).map((line) => ({
      line,
      size: b.size,
      font: f,
      color: b.color,
    }));
  });

  const neededHeight =
    14 +
    wrappedLegalRows.reduce((s, r) => s + r.size + 4, 0) +
    (wrappedFooterLines.length > 0 ? 10 + wrappedFooterLines.length * 11 : 0) +
    20;

  if (y - neededHeight < 40) {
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
    page.drawText(row.line, { x: 50, y, size: row.size, font: row.font, color: row.color });
    y -= row.size + 4;
  }

  if (wrappedFooterLines.length > 0) {
    y -= 4;
    for (const fl of wrappedFooterLines) {
      if (y < 40) {
        page = pdfDoc.addPage([595.28, 841.89]);
        y = height - 50;
      }
      page.drawText(fl, { x: 50, y, size: 8, font, color: gray });
      y -= 11;
    }
  }

  page.drawText("Document généré via Bylz (https://bylz.fr)", {
    x: 50, y: 24, size: 7, font, color: gray,
  });

  return await pdfDoc.save();
}

export async function downloadInvoicePdf(cfg: InvoicePdfConfig, filename = "facture.pdf"): Promise<void> {
  const pdfBytes = await generateInvoicePdfBytes(cfg);
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
