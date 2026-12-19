import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sanitizeDecimalInput, parseDecimalInput } from "../src/lib/decimal.ts";
import { generateInvoicePdfBytes, wrapPdfText } from "../src/lib/generateInvoicePdf.ts";
import { PDFDocument } from "pdf-lib";

describe("Lot 24 - Saisie décimale (point et virgule)", () => {
  it("préserve les états intermédiaires avec point ou virgule sans effacer le champ", () => {
    assert.equal(sanitizeDecimalInput("12."), "12.");
    assert.equal(sanitizeDecimalInput("12,"), "12,");
    assert.equal(sanitizeDecimalInput("0."), "0.");
    assert.equal(sanitizeDecimalInput("12.50"), "12.50");
    assert.equal(sanitizeDecimalInput("12,50"), "12,50");
    assert.equal(sanitizeDecimalInput("12.5.3"), "12.53");
    assert.equal(sanitizeDecimalInput("12,5.3"), "12,53");
    assert.equal(sanitizeDecimalInput("abc12.5€"), "12.5");
  });

  it("parse correctement point et virgule en nombre", () => {
    assert.equal(parseDecimalInput("12.50"), 12.5);
    assert.equal(parseDecimalInput("12,50"), 12.5);
    assert.equal(parseDecimalInput("12."), 12);
    assert.equal(parseDecimalInput("12,"), 12);
    assert.equal(parseDecimalInput(".5"), 0.5);
    assert.equal(parseDecimalInput(",5"), 0.5);
    assert.equal(parseDecimalInput("0"), 0);
    assert.equal(parseDecimalInput(""), null);
    assert.equal(parseDecimalInput("."), null);
    assert.equal(parseDecimalInput(","), null);
  });

  it("gère les valeurs négatives (avoirs) et les bornes min/max", () => {
    assert.equal(sanitizeDecimalInput("-45,50", { allowNegative: true }), "-45,50");
    assert.equal(sanitizeDecimalInput("-45,50", { allowNegative: false }), "45,50");
    assert.equal(parseDecimalInput("-45.5", { allowNegative: true }), -45.5);
    assert.equal(parseDecimalInput("-45,5", { allowNegative: true }), -45.5);
    assert.equal(parseDecimalInput("-", { allowNegative: true }), null);
    assert.equal(parseDecimalInput("150", { min: 0, max: 100 }), 100);
  });
});

describe("Lot 24 - PDF client avec Note en haut et colonne TVA", () => {
  it("génère un PDF valide en régime TVA avec note véhicule et taux par ligne", async () => {
    const bytes = await generateInvoicePdfBytes({
      companyName: "MON AUTO",
      address: "1 rue du Garage, 75000 Paris",
      siret: "84957894300029",
      invoiceNumber: "DEV-2026-002",
      issueDate: "2026-12-15",
      dueDate: "2027-01-14",
      clientName: "Client Test",
      clientAddress: "2 rue Test, 75000 Paris",
      note: "MINI CLUBMAN\nBZ263KV",
      lines: [
        { description: "Kit d'embrayage avec volant moteur", quantity: 1, unitPrice: 725, vatRate: 20 },
        { description: "Main d'oeuvre", quantity: 7, unitPrice: 60, vatRate: 20 },
      ],
      vatRegime: "vat20",
      accentColor: "#7C6FE0",
    });
    assert.ok(bytes instanceof Uint8Array && bytes.length > 800);
  });

  it("génère un PDF valide en franchise en base sans colonne TVA", async () => {
    const bytes = await generateInvoicePdfBytes({
      companyName: "Studio Test",
      invoiceNumber: "FAC-2026-010",
      issueDate: "2026-12-18",
      clientName: "Client B2C",
      note: "Infos importantes",
      lines: [{ description: "Prestation conseil", quantity: 2, unitPrice: 350 }],
      vatRegime: "franchise",
      accentColor: "#7C6FE0",
    });
    assert.ok(bytes instanceof Uint8Array && bytes.length > 800);
  });

  it("renvoie à la ligne une description de 120 caractères sans troncature et gère le saut de page", async () => {
    const longDesc =
      "Remplacement complet du kit d'embrayage avec volant moteur bi-masse, butee hydraulique, purge et essai routier complet";
    assert.ok(longDesc.length >= 118 && longDesc.length <= 125, `length=${longDesc.length}`);

    // Test direct de wrapPdfText (largeur 6 colonnes = 215pt, ~5pt par caractère)
    const wrapped = wrapPdfText(longDesc, (s) => s.length * 5, 215);
    assert.ok(wrapped.length >= 3, `Expected >= 3 wrapped lines, got ${wrapped.length}`);
    assert.equal(wrapped.join(" "), longDesc, "Aucun mot ne doit être tronqué ou perdu");
    for (const line of wrapped) {
      assert.ok(line.length * 5 <= 215, `Line exceeded maxWidth: "${line}"`);
    }

    // Test PDF multi-lignes avec descriptions longues -> déclenche un saut de page propre
    const manyLines = Array.from({ length: 14 }, (_, i) => ({
      description: `${i + 1}. ${longDesc}`,
      quantity: 1,
      unitPrice: 120,
      vatRate: 20,
    }));
    const bytes = await generateInvoicePdfBytes({
      companyName: "MON AUTO",
      address: "1 rue du Garage, 75000 Paris",
      siret: "84957894300029",
      invoiceNumber: "DEV-2026-099",
      issueDate: "2026-12-18",
      dueDate: "2027-01-17",
      clientName: "Client Test",
      clientAddress: "2 rue Test, 75000 Paris",
      note: "MINI CLUBMAN\nBZ263KV",
      lines: manyLines,
      vatRegime: "vat20",
      accentColor: "#7C6FE0",
    });
    const loaded = await PDFDocument.load(bytes);
    assert.ok(loaded.getPageCount() >= 2, `Expected multi-page PDF (>=2), got ${loaded.getPageCount()}`);
  });

  it("extrait le texte du PDF et vérifie Conditions de règlement, pénalités, indemnité 40 € et footer (facture 30 lignes 2+ pages et devis court)", async () => {
    const pdfjsLib: any = await import("pdfjs-dist/legacy/build/pdf.mjs");

    async function extractPdfText(pdfBytes: Uint8Array): Promise<{ text: string; pages: number }> {
      const loadingTask = pdfjsLib.getDocument({ data: pdfBytes, useSystemFonts: true });
      const pdf = await loadingTask.promise;
      let fullText = "";
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        fullText += content.items.map((it: any) => it.str).join(" ") + "\n";
      }
      return { text: fullText, pages: pdf.numPages };
    }

    // 1) Facture longue (30 lignes, 2+ pages) avec rue + CP/ville séparés (vendeur et client)
    const longInvoiceBytes = await generateInvoicePdfBytes({
      companyName: "MON AUTO",
      companyStructure: "sarl",
      address: "113 BIS AVENUE JEAN MERMOZ",
      postalCode: "33320",
      city: "EYSINES",
      siret: "84957894300029",
      vatNumber: "FR52849578943",
      documentType: "invoice",
      paymentTerms: "30d",
      invoiceNumber: "FAC-2026-LONG",
      issueDate: "2026-12-18",
      dueDate: "2027-01-17",
      clientName: "EURL MON AUTO AGENCE",
      clientType: "b2c",
      clientAddress: "14 rue du college technique, BAT A1",
      clientPostalCode: "33320",
      clientCity: "eysines",
      note: "PRESTATION DE CARTE GRISE (30 DOSSIERS)",
      lines: Array.from({ length: 30 }, (_, i) => ({
        description: `Prestation carte grise dossier numero ${i + 1}`,
        quantity: 1,
        unitPrice: 200,
        vatRate: 20,
      })),
      vatRegime: "vat20",
      accentColor: "#7C6FE0",
      footerNotes: "SARL MON AUTO - Capital 10 000 EUR - RCS Bordeaux.",
    });

    const longExtracted = await extractPdfText(longInvoiceBytes);
    assert.ok(longExtracted.pages >= 2, `Expected >= 2 pages for 30-line invoice, got ${longExtracted.pages}`);
    assert.match(longExtracted.text, /113 BIS AVENUE JEAN MERMOZ/);
    assert.match(longExtracted.text, /33320 EYSINES/);
    assert.match(longExtracted.text, /14 rue du college technique, BAT A1/);
    assert.match(longExtracted.text, /33320 eysines/);
    assert.match(longExtracted.text, /Conditions de r.*glement\s*:\s*30 jours/i);
    assert.match(longExtracted.text, /P.*nalit.*s de retard/i);
    assert.match(longExtracted.text, /Indemnit.*forfaitaire de recouvrement\s*:\s*40/i);
    assert.match(longExtracted.text, /Escompte/i);
    assert.match(longExtracted.text, /FR52849578943/);
    assert.match(longExtracted.text, /RCS Bordeaux/);

    // 2) Devis court (1 page)
    const shortQuoteBytes = await generateInvoicePdfBytes({
      companyName: "MON AUTO",
      companyStructure: "sarl",
      address: "113 BIS AVENUE JEAN MERMOZ, 33320 EYSINES",
      siret: "84957894300029",
      vatNumber: "FR52849578943",
      documentType: "quote",
      paymentTerms: "30d",
      invoiceNumber: "DEV-2026-002",
      issueDate: "2026-12-15",
      dueDate: "2027-01-14",
      clientName: "Client Devis",
      clientType: "b2b",
      clientSiret: "80324591200024",
      note: "MINI CLUBMAN\nBZ263KV",
      lines: [
        { description: "Kit d'embrayage avec volant moteur", quantity: 1, unitPrice: 725, vatRate: 20 },
      ],
      vatRegime: "vat20",
      accentColor: "#7C6FE0",
      footerNotes: "Devis valable 30 jours - SARL MON AUTO.",
    });

    const shortExtracted = await extractPdfText(shortQuoteBytes);
    assert.equal(shortExtracted.pages, 1, `Expected 1 page for short quote, got ${shortExtracted.pages}`);
    assert.match(shortExtracted.text, /Conditions de r.*glement\s*:\s*30 jours/i);
    assert.match(shortExtracted.text, /P.*nalit.*s de retard/i);
    assert.match(shortExtracted.text, /40/);
    assert.match(shortExtracted.text, /Devis valable 30 jours/);
  });
});
