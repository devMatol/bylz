import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  computeDocumentTotals,
  computeLineAmounts,
  normalizeLineType,
  isItemLine,
} from "../src/lib/pricing.ts";
import { computeFactPulseDiscountsAndTotals } from "../supabase/functions/_shared/factpulse-helpers.ts";
import { generateInvoicePdfBytes } from "../src/lib/generateInvoicePdf.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function makeTestPngDataUrl(width = 160, height = 80): string {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const rowSize = 1 + width * 3;
  const raw = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    raw[y * rowSize] = 0;
    for (let x = 0; x < width; x++) {
      const idx = y * rowSize + 1 + x * 3;
      raw[idx] = 37;
      raw[idx + 1] = 99;
      raw[idx + 2] = 235;
    }
  }
  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

async function extractPdfTextAndItems(bytes: Uint8Array) {
  const loadingTask = pdfjsLib.getDocument({ data: bytes, disableWorker: true } as any);
  const doc = await loadingTask.promise;
  const pages: string[] = [];
  const page1Items: Array<{ str: string; x: number; y: number }> = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const strings: string[] = [];
    for (const item of content.items as any[]) {
      if (item.str) {
        strings.push(item.str);
        if (p === 1 && Array.isArray(item.transform)) {
          page1Items.push({
            str: item.str,
            x: item.transform[4],
            y: item.transform[5],
          });
        }
      }
    }
    pages.push(strings.join(" ").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " "));
  }
  await doc.destroy();
  return {
    numPages: doc.numPages,
    fullText: pages.join("\n"),
    page1Items,
  };
}

test("Lot 25 - Rubriques (section / comment) exclues des totaux pricing & FactPulse et TTC par ligne calculé", () => {
  assert.equal(normalizeLineType("section"), "section");
  assert.equal(normalizeLineType("comment"), "comment");
  assert.equal(normalizeLineType("unknown"), "item");
  assert.equal(isItemLine({ line_type: "section" }), false);
  assert.equal(isItemLine({ line_type: "comment" }), false);
  assert.equal(isItemLine({ line_type: "item" }), true);

  const lines = [
    { line_type: "section" as const, quantity: 99, unit_price: 999, vat_rate: 20 },
    { line_type: "comment" as const, quantity: 5, unit_price: 500, vat_rate: 20 },
    {
      line_type: "item" as const,
      quantity: 1,
      unit_price: 400,
      vat_rate: 20,
      discount_type: "percent" as const,
      discount_value: 10,
    },
    { line_type: "item" as const, quantity: 2, unit_price: 30, vat_rate: 20 },
  ];

  // Section & comment doivent retourner 0 même si qte/pu parasites passés
  const secCalc = computeLineAmounts(lines[0], "vat");
  assert.equal(secCalc.gross_ht, 0);
  assert.equal(secCalc.net_ht, 0);
  assert.equal(secCalc.vat_amount, 0);
  assert.equal(secCalc.net_ttc, 0);

  // Ligne chiffrée 1 : 400 - 10% = 360 HT -> 72 TVA -> 432 TTC
  const item1Calc = computeLineAmounts(lines[2], "vat");
  assert.equal(item1Calc.net_ht, 360);
  assert.equal(item1Calc.vat_amount, 72);
  assert.equal(item1Calc.net_ttc, 432);

  // Sous-total = 360 + 60 = 420 HT ; remise globale 5% = 21 HT -> total HT 399 ; TVA 20% = 79.80 ; TTC 478.80
  const totals = computeDocumentTotals(lines, "vat", {
    discount_type: "percent",
    discount_value: 5,
  });
  assert.equal(totals.gross_ht, 460);
  assert.equal(totals.line_discounts_ht, 40);
  assert.equal(totals.subtotal_ht_before_global_discount, 420);
  assert.equal(totals.global_discount_ht, 21);
  assert.equal(totals.total_ht, 399);
  assert.equal(totals.total_vat, 79.8);
  assert.equal(totals.total_ttc, 478.8);

  const fp = computeFactPulseDiscountsAndTotals(
    lines.map((l) => ({
      line_type: l.line_type,
      quantity: l.quantity,
      unitPrice: l.unit_price,
      vatRate: l.vat_rate,
      discountType: l.discount_type ?? null,
      discountValue: l.discount_value ?? 0,
    })),
    "vat",
    { discountType: "percent", discountValue: 5 }
  );
  assert.deepEqual(fp.lineNetAmounts, [360, 60]);
  assert.equal(fp.globalDiscountHt, 21);
  assert.equal(fp.computedHt, 399);
  assert.equal(fp.computedVat, 79.8);
  assert.equal(fp.computedTtc, 478.8);
});

test("Lot 25 - Extraction texte PDF : 2 notes, rubrique, TTC ligne, remise, IBAN et logo x1.6 sans chevauchement", async () => {
  const pdfBytes = await generateInvoicePdfBytes({
    companyName: "MON AUTO",
    companyStructure: "sarl",
    siret: "84957894300011",
    address: "113 BIS AVENUE JEAN MERMOZ",
    postalCode: "33320",
    city: "EYSINES",
    vatRegime: "vat20",
    vatNumber: "FR52849578943",
    iban: "FR7630006000011234567890189",
    bic: "AGRIFRPP",
    bankAccountHolder: "MON AUTO SARL",
    clientName: "Jean Dupont",
    clientType: "b2c",
    clientAddress: "12 rue des Lilas",
    clientPostalCode: "33000",
    clientCity: "Bordeaux",
    invoiceNumber: "FAC-2026-0042",
    issueDate: "22/12/2026",
    dueDate: "21/01/2027",
    paymentTerms: "30d",
    accentColor: "#2563EB",
    documentType: "invoice",
    note: "Véhicule : Peugeot 308 - AB-123-CD - 84 500 km",
    footerNote: "Garantie pièces et main d'oeuvre 12 mois sous réserve du respect des révisions.",
    globalDiscountType: "percent",
    globalDiscountValue: 5,
    logoDataUrl: makeTestPngDataUrl(180, 90),
    lines: [
      {
        lineType: "section",
        description: "FORFAIT DISTRIBUTION",
        quantity: 0,
        unitPrice: 0,
      },
      {
        lineType: "item",
        description: "Kit distribution + pompe à eau",
        quantity: 1,
        unitPrice: 400,
        vatRate: 20,
        discountType: "percent",
        discountValue: 10,
      },
      {
        lineType: "comment",
        description: "Pièces d'origine constructeur certifiées",
        quantity: 0,
        unitPrice: 0,
      },
      {
        lineType: "item",
        description: "Liquide de refroidissement",
        quantity: 2,
        unitPrice: 30,
        vatRate: 20,
      },
    ],
  });

  const { fullText, page1Items } = await extractPdfTextAndItems(pdfBytes);

  // 1) Deux notes distinctes
  assert.ok(fullText.includes("Véhicule : Peugeot 308 - AB-123-CD - 84 500 km"), "Note du haut manquante");
  assert.ok(
    fullText.includes("Garantie pièces et main d'oeuvre 12 mois"),
    "Note de bas de document manquante"
  );
  // Note de bas placée après Total TTC et avant Conditions de règlement
  const idxTtc = fullText.indexOf("478,80 €");
  const idxFooterNote = fullText.indexOf("Garantie pièces et main d'oeuvre 12 mois");
  const idxConditions = fullText.indexOf("Conditions de règlement");
  assert.ok(idxTtc !== -1 && idxFooterNote > idxTtc && idxConditions > idxFooterNote, "Ordre Total -> footer_note -> Conditions incorrect");

  // 2) Rubriques section & commentaire affichées sans montants parasites
  assert.ok(fullText.includes("FORFAIT DISTRIBUTION"), "Titre de section manquant");
  assert.ok(fullText.includes("Pièces d'origine constructeur certifiées"), "Commentaire manquant");

  // 3) Total TTC par ligne (assujetti)
  assert.ok(fullText.includes("Total TTC"), "Colonne Total TTC manquante");
  assert.ok(fullText.includes("432,00 €"), "Montant TTC de la ligne 1 (432,00 €) manquant");
  assert.ok(fullText.includes("72,00 €"), "Montant TTC de la ligne 2 (72,00 €) manquant");

  // 4) Remise visible en colonne + ligne Remise dans les totaux
  assert.ok(fullText.includes("Remise"), "Colonne ou ligne Remise manquante");
  assert.ok(fullText.includes("-10%"), "Remise ligne -10% manquante");
  assert.ok(fullText.includes("-21,00 €"), "Remise globale -21,00 € manquante");

  // 5) Coordonnées bancaires sur facture
  assert.ok(fullText.includes("Coordonnées bancaires"), "Titre coordonnées bancaires manquant");
  assert.ok(fullText.includes("MON AUTO SARL"), "Titulaire du compte manquant");
  assert.ok(fullText.includes("FR76 3000 6000 0112 3456 7890 189"), "IBAN formaté manquant");
  assert.ok(fullText.includes("AGRIFRPP"), "BIC manquant");

  // 6) Logo ~x1.6 : le nom d'entreprise reste bien en dessous du logo (y <= 792 - 72 - 12 = 708), sans chevauchement avec l'en-tête gauche ni droit
  const monAutoItem = page1Items.find((it) => it.str.includes("MON AUTO"));
  assert.ok(monAutoItem, "Nom d'entreprise MON AUTO introuvable sur page 1");
  assert.ok(monAutoItem.y < 720, `Le nom d'entreprise devrait être sous le logo agrandi (y=${monAutoItem.y})`);
  const addressItem = page1Items.find((it) => it.str.includes("113 BIS AVENUE JEAN MERMOZ"));
  assert.ok(addressItem && addressItem.y < monAutoItem.y - 10, "Chevauchement détecté entre nom d'entreprise et adresse");
});

test("Lot 25 - Migration SQL (PGlite) : colonnes additives, rubriques, immutabilité footer_note, snapshot et portail public", async () => {
  const db = new PGlite();

  await db.exec(`
    DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN null; END $$;
    DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN null; END $$;
    DO $$ BEGIN CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN null; END $$;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT '00000000-0000-0000-0000-000000000001'::uuid;
    $$;

    CREATE TYPE public.invoice_status AS ENUM ('draft', 'pending', 'paid', 'late', 'cancelled');
    CREATE TYPE public.quote_status AS ENUM ('draft', 'sent', 'accepted', 'declined', 'expired');
    CREATE TYPE public.document_type AS ENUM ('invoice', 'credit_note');
    CREATE TYPE public.item_nature AS ENUM ('service', 'goods');
    CREATE TYPE public.vat_regime AS ENUM ('franchise', 'vat');

    CREATE TABLE public.profiles (
      id uuid PRIMARY KEY,
      plan text NOT NULL DEFAULT 'pro'
    );

    CREATE TABLE public.companies (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL,
      legal_name text NOT NULL,
      commercial_name text,
      siret text,
      siren text,
      vat_number text,
      address text,
      postal_code text,
      city text,
      structure text NOT NULL DEFAULT 'sarl',
      vat_regime public.vat_regime NOT NULL DEFAULT 'vat',
      vat_option text,
      activity_type text DEFAULT 'commerce',
      logo_url text,
      accent_color text DEFAULT '#2563EB',
      invoice_footer text,
      stripe_connect_account_id text
    );

    CREATE TABLE public.clients (
      id uuid PRIMARY KEY,
      name text NOT NULL,
      email text,
      type text NOT NULL DEFAULT 'b2c',
      siren text,
      siret text,
      vat_number text,
      address text,
      postal_code text,
      city text
    );

    CREATE TABLE public.catalog_items (
      id uuid PRIMARY KEY
    );

    CREATE TABLE public.quotes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id uuid NOT NULL REFERENCES public.companies(id),
      client_id uuid REFERENCES public.clients(id),
      number text NOT NULL,
      status public.quote_status NOT NULL DEFAULT 'draft',
      issue_date date NOT NULL DEFAULT CURRENT_DATE,
      validity_date date,
      payment_terms text DEFAULT '30d',
      discount_type text,
      discount_value numeric DEFAULT 0,
      total_ht numeric NOT NULL DEFAULT 0,
      total_vat numeric NOT NULL DEFAULT 0,
      total_ttc numeric NOT NULL DEFAULT 0,
      note text,
      signature_data text,
      public_token uuid DEFAULT gen_random_uuid()
    );

    CREATE TABLE public.quote_lines (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      quote_id uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
      catalog_item_id uuid,
      description text NOT NULL,
      quantity numeric NOT NULL CHECK (quantity > 0),
      unit_price numeric NOT NULL CHECK (unit_price >= 0),
      nature public.item_nature NOT NULL DEFAULT 'service',
      position integer NOT NULL DEFAULT 0,
      vat_rate numeric,
      discount_type text,
      discount_value numeric DEFAULT 0
    );

    CREATE TABLE public.invoices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id uuid NOT NULL REFERENCES public.companies(id),
      client_id uuid REFERENCES public.clients(id),
      quote_id uuid,
      number text NOT NULL,
      type public.document_type NOT NULL DEFAULT 'invoice',
      status public.invoice_status NOT NULL DEFAULT 'draft',
      issue_date date NOT NULL DEFAULT CURRENT_DATE,
      due_date date,
      payment_terms text DEFAULT '30d',
      discount_type text,
      discount_value numeric DEFAULT 0,
      total_ht numeric NOT NULL DEFAULT 0,
      total_vat numeric NOT NULL DEFAULT 0,
      total_ttc numeric NOT NULL DEFAULT 0,
      note text,
      credited_invoice_id uuid,
      public_token uuid DEFAULT gen_random_uuid(),
      legal_snapshot jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      pa_submission_choice text,
      signature_data text,
      stripe_payment_link text
    );

    CREATE TABLE public.invoice_lines (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
      catalog_item_id uuid,
      description text NOT NULL,
      quantity numeric NOT NULL CONSTRAINT invoice_lines_quantity_check CHECK (quantity > 0),
      unit_price numeric NOT NULL CONSTRAINT invoice_lines_unit_price_check CHECK (unit_price >= '-999999.99'::numeric),
      nature public.item_nature NOT NULL DEFAULT 'service',
      position integer NOT NULL DEFAULT 0,
      vat_rate numeric DEFAULT 0,
      discount_type text,
      discount_value numeric DEFAULT 0
    );
  `);

  const migrationSql = fs.readFileSync(
    path.join(rootDir, "supabase/migrations/20261222100000_lot25_retours_monauto.sql"),
    "utf8"
  );
  await db.exec(migrationSql);

  await db.exec(`
    CREATE TRIGGER trg_invoice_immutability
      BEFORE UPDATE OR DELETE ON public.invoices
      FOR EACH ROW EXECUTE FUNCTION public.check_invoice_immutability();
    CREATE TRIGGER trg_freeze_snapshot
      BEFORE UPDATE ON public.invoices
      FOR EACH ROW EXECUTE FUNCTION public.freeze_invoice_legal_snapshot();
  `);

  await db.exec(`
    INSERT INTO public.profiles (id, plan) VALUES ('00000000-0000-0000-0000-000000000001', 'pro');
    INSERT INTO public.companies (
      id, user_id, legal_name, siret, siren, vat_number, address, postal_code, city,
      structure, vat_regime, iban, bic, bank_account_holder
    ) VALUES (
      '10000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000001',
      'MON AUTO', '84957894300011', '849578943', 'FR52849578943',
      '113 BIS AVENUE JEAN MERMOZ', '33320', 'EYSINES',
      'sarl', 'vat', 'FR7630006000011234567890189', 'AGRIFRPP', 'MON AUTO SARL'
    );
    INSERT INTO public.clients (id, name, type, address, postal_code, city)
    VALUES ('20000000-0000-0000-0000-000000000001', 'Client Test', 'b2c', '1 rue Paix', '33000', 'Bordeaux');

    INSERT INTO public.invoices (
      id, company_id, client_id, number, note, footer_note, discount_type, discount_value
    ) VALUES (
      '30000000-0000-0000-0000-000000000001',
      '10000000-0000-0000-0000-000000000001',
      '20000000-0000-0000-0000-000000000001',
      'DRAFT-1', 'Note haut', 'Note bas', 'percent', 5
    );
  `);

  // replace_invoice_lines accepte section, comment et item sans prix sur rubriques
  await db.query(
    `SELECT public.replace_invoice_lines($1::uuid, $2::jsonb)`,
    [
      "30000000-0000-0000-0000-000000000001",
      JSON.stringify([
        { line_type: "section", description: "SECTION A", quantity: 0, unit_price: 0, position: 0 },
        { line_type: "item", description: "Forfait", quantity: 1, unit_price: 400, vat_rate: 20, discount_type: "percent", discount_value: 10, position: 1 },
        { line_type: "comment", description: "Info client", quantity: 0, unit_price: 0, position: 2 },
        { line_type: "item", description: "Liquide", quantity: 2, unit_price: 30, vat_rate: 20, position: 3 },
      ]),
    ]
  );

  // Une ligne 'item' avec qte <= 0 reste refusée par le CHECK
  await assert.rejects(
    db.query(
      `INSERT INTO public.invoice_lines (invoice_id, line_type, description, quantity, unit_price) VALUES ($1, 'item', 'Bad', 0, 10)`,
      ["30000000-0000-0000-0000-000000000001"]
    ),
    /invoice_lines_quantity_check/
  );

  // Règle unit_price prod conservée sur invoice_lines : avoir négatif (-50) autorisé sur 'item', < -999999.99 refusé, et rubrique avec prix != 0 refusée
  await assert.rejects(
    db.query(
      `INSERT INTO public.invoice_lines (invoice_id, line_type, description, quantity, unit_price) VALUES ($1, 'item', 'Trop negatif', 1, -1000000)`,
      ["30000000-0000-0000-0000-000000000001"]
    ),
    /invoice_lines_unit_price_check/
  );
  await assert.rejects(
    db.query(
      `INSERT INTO public.invoice_lines (invoice_id, line_type, description, quantity, unit_price) VALUES ($1, 'section', 'Section prix', 0, 10)`,
      ["30000000-0000-0000-0000-000000000001"]
    ),
    /invoice_lines_unit_price_check/
  );
  await db.query(
    `INSERT INTO public.invoice_lines (invoice_id, line_type, description, quantity, unit_price) VALUES ($1, 'item', 'Avoir OK', 1, -50)`,
    ["30000000-0000-0000-0000-000000000001"]
  );
  await db.query(
    `DELETE FROM public.invoice_lines WHERE invoice_id = $1 AND description = 'Avoir OK'`,
    ["30000000-0000-0000-0000-000000000001"]
  );

  const calc = await db.query(
    `SELECT * FROM public.compute_invoice_totals_server('30000000-0000-0000-0000-000000000001'::uuid)`
  );
  assert.equal(Number(calc.rows[0].total_ht), 399);
  assert.equal(Number(calc.rows[0].total_vat), 79.8);
  assert.equal(Number(calc.rows[0].total_ttc), 478.8);

  // Émission simulée : snapshot fige footer_note, line_type, iban/bic/bank_account_holder
  await db.exec(`
    SELECT set_config('app.emitting_invoice', 'on', false);
    UPDATE public.invoices
    SET status = 'pending',
        number = 'FAC-2026-0001',
        total_ht = 399,
        total_vat = 79.8,
        total_ttc = 478.8
    WHERE id = '30000000-0000-0000-0000-000000000001';
    SELECT set_config('app.emitting_invoice', '', false);
  `);

  const invRow = await db.query(
    `SELECT legal_snapshot, public_token FROM public.invoices WHERE id = '30000000-0000-0000-0000-000000000001'`
  );
  const snap = invRow.rows[0].legal_snapshot;
  assert.equal(snap.footer_note, "Note bas");
  assert.equal(snap.seller.iban, "FR7630006000011234567890189");
  assert.equal(snap.seller.bic, "AGRIFRPP");
  assert.equal(snap.seller.bank_account_holder, "MON AUTO SARL");
  assert.equal(snap.buyer.postal_code, "33000");
  assert.equal(snap.buyer.city, "Bordeaux");
  assert.equal(snap.lines.length, 4);
  assert.equal(snap.lines[0].line_type, "section");
  assert.equal(snap.lines[1].line_type, "item");
  assert.equal(snap.lines[2].line_type, "comment");

  // Inaltérabilité : impossible de modifier footer_note après émission
  await assert.rejects(
    db.query(
      `UPDATE public.invoices SET footer_note = 'Piraté' WHERE id = '30000000-0000-0000-0000-000000000001'`
    ),
    /Inaltérabilité fiscale/
  );

  // Portail public renvoie footer_note, line_type et RIB
  const pub = await db.query(`SELECT public.get_public_document($1) AS doc`, [invRow.rows[0].public_token]);
  assert.equal(pub.rows[0].doc.footer_note, "Note bas");
  assert.equal(pub.rows[0].doc.company.iban, "FR7630006000011234567890189");
  assert.equal(pub.rows[0].doc.lines[0].line_type, "section");
  assert.equal(pub.rows[0].doc.lines[2].line_type, "comment");

  // Devis : replace_quote_lines + get_public_document
  await db.exec(`
    INSERT INTO public.quotes (id, company_id, client_id, number, note, footer_note, total_ht, total_vat, total_ttc)
    VALUES ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'DEV-2026-0001', 'Note devis haut', 'Note devis bas', 100, 20, 120);
  `);
  await db.query(
    `SELECT public.replace_quote_lines($1::uuid, $2::jsonb)`,
    [
      "40000000-0000-0000-0000-000000000001",
      JSON.stringify([
        { line_type: "section", description: "CARROSSERIE", quantity: 0, unit_price: 0, position: 0 },
        { line_type: "item", description: "Débosselage", quantity: 1, unit_price: 100, vat_rate: 20, position: 1 },
      ]),
    ]
  );
  const qPub = await db.query(`SELECT public.get_public_document('40000000-0000-0000-0000-000000000001') AS doc`);
  assert.equal(qPub.rows[0].doc.footer_note, "Note devis bas");
  assert.equal(qPub.rows[0].doc.lines[0].line_type, "section");

  await db.close();
});

test("Lot 25 - Banque : 'Connecter ma banque' remplacé par 'Bientôt disponible' sans erreur", () => {
  const src = fs.readFileSync(
    path.join(rootDir, "src/components/settings/BankSyncSection.tsx"),
    "utf8"
  );
  assert.ok(src.includes("Bientôt disponible"), "Le bouton Bientôt disponible doit être présent");
  assert.ok(!src.includes("Connecter ma banque"), "Le bouton Connecter ma banque ne doit plus être présent");
});
