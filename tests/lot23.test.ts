import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  computeDocumentTotals,
  computeLineAmounts,
  resolveLineVatRate,
} from "../src/lib/pricing.ts";
import {
  normalizePhoneForSearch,
  phoneMatchesQuery,
  formatPhoneDisplay,
} from "../src/lib/phone.ts";
import {
  computeFactPulseDiscountsAndTotals,
  verifyInvoiceTotalsConcordance,
} from "../supabase/functions/_shared/factpulse-helpers.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Lot 23 - Remise ligne en pourcentage puis TVA sur la base remisée", () => {
  const res = computeDocumentTotals(
    [
      {
        quantity: 2,
        unit_price: 100,
        vat_rate: 20,
        discount_type: "percent",
        discount_value: 10,
      },
    ],
    "vat"
  );
  assert.equal(res.gross_ht, 200);
  assert.equal(res.line_discounts_ht, 20);
  assert.equal(res.total_ht, 180);
  assert.equal(res.total_vat, 36);
  assert.equal(res.total_ttc, 216);
});

test("Lot 23 - Remise ligne en euros plafonnée au brut de la ligne", () => {
  const line = computeLineAmounts(
    {
      quantity: 1,
      unit_price: 50,
      vat_rate: 20,
      discount_type: "amount",
      discount_value: 80,
    },
    "vat"
  );
  assert.equal(line.gross_ht, 50);
  assert.equal(line.discount_ht, 50);
  assert.equal(line.net_ht, 0);
  assert.equal(line.vat_amount, 0);
});

test("Lot 23 - Combinaison remise ligne + remise globale multi-TVA avec arrondis cohérents", () => {
  const res = computeDocumentTotals(
    [
      {
        quantity: 3,
        unit_price: 33.33,
        vat_rate: 20,
        discount_type: "percent",
        discount_value: 5,
      },
      {
        quantity: 1,
        unit_price: 100,
        vat_rate: 10,
        discount_type: "amount",
        discount_value: 15,
      },
    ],
    "vat",
    { discount_type: "percent", discount_value: 10 }
  );
  assert.equal(res.gross_ht, 199.99);
  assert.equal(res.line_discounts_ht, 20);
  assert.equal(res.subtotal_ht_before_global_discount, 179.99);
  assert.equal(res.global_discount_ht, 18);
  assert.equal(res.total_ht, 161.99);
  const allocSum = Math.round(res.vat_breakdown.reduce((s, b) => s + b.global_discount_allocated, 0) * 100) / 100;
  assert.equal(allocSum, res.global_discount_ht);
  assert.equal(res.total_ttc, Math.round((res.total_ht + res.total_vat) * 100) / 100);
});

test("Lot 23 - Avoirs (montants négatifs) avec remises ligne et globale", () => {
  const res = computeDocumentTotals(
    [
      {
        quantity: 1,
        unit_price: -200,
        vat_rate: 20,
        discount_type: "percent",
        discount_value: 10,
      },
    ],
    "vat",
    { discount_type: "amount", discount_value: 20 }
  );
  assert.equal(res.gross_ht, -200);
  assert.equal(res.line_discounts_ht, -20);
  assert.equal(res.subtotal_ht_before_global_discount, -180);
  assert.equal(res.global_discount_ht, -20);
  assert.equal(res.total_ht, -160);
  assert.equal(res.total_vat, -32);
  assert.equal(res.total_ttc, -192);
});

test("Lot 23 - Franchise en base garde 0 TVA même avec remises", () => {
  const res = computeDocumentTotals(
    [
      {
        quantity: 2,
        unit_price: 150,
        vat_rate: 20,
        discount_type: "percent",
        discount_value: 10,
      },
    ],
    "franchise",
    { discount_type: "amount", discount_value: 20 }
  );
  assert.equal(res.total_ht, 250);
  assert.equal(res.total_vat, 0);
  assert.equal(res.total_ttc, 250);
});

test("Lot 23 - FactPulse allowances EN 16931 et concordance arithmétique", () => {
  const fpLines = [
    { quantity: 2, unitPrice: 100, vatRate: 20, discountType: "percent" as const, discountValue: 10 },
    { quantity: 1, unitPrice: 50, vatRate: 10 },
  ];
  const globalDisc = { discountType: "amount" as const, discountValue: 23 };
  const calc = computeFactPulseDiscountsAndTotals(fpLines, "vat", globalDisc);

  assert.equal(calc.lineAllowances[0].length, 1);
  assert.equal(calc.lineAllowances[0][0].chargeIndicator, false);
  assert.equal(calc.lineAllowances[0][0].actualAmount, 20);
  assert.equal(calc.lineAllowances[0][0].calculationPercent, 10);
  assert.equal(calc.documentAllowances.length, 2);

  const ok = verifyInvoiceTotalsConcordance(
    fpLines,
    calc.computedHt,
    calc.computedVat,
    calc.computedTtc,
    "vat",
    globalDisc
  );
  assert.equal(ok.valid, true);

  const ko = verifyInvoiceTotalsConcordance(
    fpLines,
    calc.computedHt + 10,
    calc.computedVat,
    calc.computedTtc + 10,
    "vat",
    globalDisc
  );
  assert.equal(ko.valid, false);
});

test("Lot 23 - Résolution TVA (franchise vs vat et ancien devis à vat_rate null)", () => {
  assert.equal(resolveLineVatRate(20, "franchise"), 0);
  assert.equal(resolveLineVatRate(null, "franchise"), 0);
  assert.equal(resolveLineVatRate(null, "vat"), 20);
  assert.equal(resolveLineVatRate(undefined, "vat"), 20);
  assert.equal(resolveLineVatRate(5.5, "vat"), 5.5);
  assert.equal(resolveLineVatRate(0, "vat"), 0);

  const apiSrc = readSrc("src/lib/api.ts");
  assert.equal(apiSrc.includes('computeTotals(input.lines, "franchise")'), false);
  assert.equal(apiSrc.includes("vatDefaulted"), true);

  const invNewSrc = readSrc("src/pages/InvoiceNewPage.tsx");
  assert.equal(invNewSrc.includes('params.get("notice") === "vat_defaulted"'), true);

  const migSrc = readSrc("supabase/migrations/20261212103259_lot23_discounts_vat_phone.sql");
  assert.equal(migSrc.includes("ADD COLUMN IF NOT EXISTS vat_rate numeric,"), true);
});

test("Lot 23 - Téléphone client : normalisation, recherche (+33 vs 0, espaces, points, tirets) et formatage", () => {
  assert.equal(normalizePhoneForSearch("06 00 00 00 01"), "0600000001");
  assert.equal(normalizePhoneForSearch("06.00.00.00.01"), "0600000001");
  assert.equal(normalizePhoneForSearch("06-00-00-00-01"), "0600000001");
  assert.equal(normalizePhoneForSearch("+33 6 00 00 00 01"), "0600000001");
  assert.equal(normalizePhoneForSearch("0033600000001"), "0600000001");

  const stored = "06 00 00 00 01";
  assert.equal(phoneMatchesQuery(stored, "06 00 00 00 01"), true);
  assert.equal(phoneMatchesQuery(stored, "0600000001"), true);
  assert.equal(phoneMatchesQuery(stored, "+33600000001"), true);
  assert.equal(phoneMatchesQuery(stored, "06.00.00"), true);
  assert.equal(phoneMatchesQuery(stored, "0799999999"), false);
  assert.equal(phoneMatchesQuery(null, "0600000001"), false);

  assert.equal(formatPhoneDisplay("+33600000001"), "06 00 00 00 01");
  assert.equal(formatPhoneDisplay("0600000001"), "06 00 00 00 01");
});

test("Lot 23 - Validation sans envoi (factures et devis) et stabilité d'édition", () => {
  const invDetail = readSrc("src/pages/InvoiceDetailPage.tsx");
  assert.equal(invDetail.includes("Valider sans envoyer"), true);
  assert.equal(invDetail.includes("handleSendByEmail"), true);
  assert.equal(invDetail.includes("Envoyer par e-mail"), true);
  const emitBlock = invDetail.slice(
    invDetail.indexOf("async function handleEmit()"),
    invDetail.indexOf("async function handleSendByEmail()")
  );
  assert.equal(emitBlock.includes("sendDocumentByEmail"), false);

  const quoteDetail = readSrc("src/pages/QuoteDetailPage.tsx");
  const statusBlock = quoteDetail.slice(
    quoteDetail.indexOf("async function setStatus("),
    quoteDetail.indexOf("async function handleSendByEmail()")
  );
  assert.equal(statusBlock.includes("sendDocumentByEmail"), false);
  assert.equal(quoteDetail.includes("Envoyer par e-mail"), true);

  const qNew = readSrc("src/pages/QuoteNewPage.tsx");
  const iNew = readSrc("src/pages/InvoiceNewPage.tsx");
  assert.equal(qNew.includes("useSearchParams"), true);
  assert.equal(qNew.includes("loadedKeyRef"), true);
  assert.equal(iNew.includes("loadedKeyRef"), true);
});
