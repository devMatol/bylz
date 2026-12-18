import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sanitizeDecimalInput, parseDecimalInput } from "../src/lib/decimal.ts";
import { generateInvoicePdfBytes } from "../src/lib/generateInvoicePdf.ts";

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
});
