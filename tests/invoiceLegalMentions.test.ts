import test from "node:test";
import assert from "node:assert/strict";
import {
  formatCompanyLegalName,
  isB2BClient,
  resolveOperationDate,
  B2B_LEGAL_PENALTY_MENTION,
  stripDuplicateVatMentionFromFooter,
} from "../src/lib/invoiceLegalMentions.ts";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

test("Mention EI : ajoutée uniquement pour micro et entrepreneur individuel", () => {
  // Micro / EI sans mention -> ajoutée
  assert.equal(formatCompanyLegalName("Jean Dupont", "micro"), "Jean Dupont EI");
  assert.equal(formatCompanyLegalName("Jean Dupont", "ei"), "Jean Dupont EI");
  assert.equal(formatCompanyLegalName("Jean Dupont", "auto_entrepreneur"), "Jean Dupont EI");

  // Si mention déjà présente -> pas de doublon
  assert.equal(formatCompanyLegalName("Jean Dupont EI", "micro"), "Jean Dupont EI");
  assert.equal(formatCompanyLegalName("Jean Dupont Entrepreneur Individuel", "micro"), "Jean Dupont Entrepreneur Individuel");

  // Sociétés -> JAMAIS de mention EI
  assert.equal(formatCompanyLegalName("Acme SASU", "sasu"), "Acme SASU");
  assert.equal(formatCompanyLegalName("Tech SARL", "sarl"), "Tech SARL");
  assert.equal(formatCompanyLegalName("Studio EURL", "eurl"), "Studio EURL");
  assert.equal(formatCompanyLegalName("Global SAS", "sas"), "Global SAS");
  assert.equal(formatCompanyLegalName("Autre Entreprise", "autre"), "Autre Entreprise");

  // Non renseigné -> aucune mention ajoutée
  assert.equal(formatCompanyLegalName("Mon Entreprise", undefined), "Mon Entreprise");
  assert.equal(formatCompanyLegalName("Mon Entreprise", null), "Mon Entreprise");
  assert.equal(formatCompanyLegalName("Mon Entreprise", ""), "Mon Entreprise");
});

test("Détection client B2B vs Particulier", () => {
  // Client explicitement B2B
  assert.equal(isB2BClient({ type: "b2b" }), true);

  // Client avec SIRET / SIREN
  assert.equal(isB2BClient({ type: "b2c", siret: "12345678900012" }), false); // type b2c explicite prime
  assert.equal(isB2BClient({ siret: "12345678900012" }), true);
  assert.equal(isB2BClient({ siren: "123456789" }), true);

  // Particulier sans SIRET
  assert.equal(isB2BClient({ type: "b2c" }), false);
  assert.equal(isB2BClient({ name: "M. Martin" }), false);
});

test("Date de prestation / vente", () => {
  assert.equal(resolveOperationDate("2026-05-10", "2026-05-15"), "2026-05-10");
  assert.equal(resolveOperationDate(undefined, "2026-05-15"), "2026-05-15");
});

test("Mention des pénalités de retard en toutes lettres", () => {
  assert.match(B2B_LEGAL_PENALTY_MENTION, /trois fois le taux d'intérêt légal/);
  assert.match(B2B_LEGAL_PENALTY_MENTION, /40 €/);
});

test("Dédoublonnage de la mention TVA 293 B dans les pieds de page", () => {
  // Cas démo /essai (GuestEditorPage) : garde la mention RCS et supprime 293 B en double
  const demoFooter =
    "Dispensé d'immatriculation au RCS en application de l'article L. 123-1-1 du code de commerce.\nTVA non applicable, art. 293 B du CGI.";
  assert.equal(
    stripDuplicateVatMentionFromFooter(demoFooter, true),
    "Dispensé d'immatriculation au RCS en application de l'article L. 123-1-1 du code de commerce."
  );

  // Cas modèle gratuit (InvoiceModelConfigurator preset) : supprime la ligne 293 B sans toucher aux autres mentions
  const modelFooter =
    "Auto-entrepreneur dispensé d'immatriculation au RCS.\nTVA non applicable, art. 293 B du CGI.\nRèglement à réception par virement bancaire.\nPénalités de retard : 3 fois le taux d'intérêt légal.";
  assert.equal(
    stripDuplicateVatMentionFromFooter(modelFooter, true),
    "Auto-entrepreneur dispensé d'immatriculation au RCS.\nRèglement à réception par virement bancaire.\nPénalités de retard : 3 fois le taux d'intérêt légal."
  );

  // Cas sur une même ligne avec préfixe Auto-entrepreneur et séparateurs
  assert.equal(
    stripDuplicateVatMentionFromFooter(
      "Dispensé d'immatriculation au RCS | Auto-entrepreneur : TVA non applicable, art. 293 B du CGI",
      true
    ),
    "Dispensé d'immatriculation au RCS"
  );

  // Cas mention seule -> chaîne vide
  assert.equal(
    stripDuplicateVatMentionFromFooter("Auto-entrepreneur : TVA non applicable, art. 293 B du CGI.", true),
    ""
  );

  // Hors franchise -> ne touche pas au pied de page si shouldStrip=false
  assert.equal(stripDuplicateVatMentionFromFooter(demoFooter, false), demoFooter);

  // Tous les aperçus HTML et le générateur PDF utilisent bien le helper partagé sans doublon
  const docPreviewSrc = readFileSync(resolve("src/components/documents/DocumentPreview.tsx"), "utf8");
  const modelCfgSrc = readFileSync(resolve("src/components/tools/InvoiceModelConfigurator.tsx"), "utf8");
  const pdfSrc = readFileSync(resolve("src/lib/generateInvoicePdf.ts"), "utf8");
  assert.match(docPreviewSrc, /stripDuplicateVatMentionFromFooter/);
  assert.equal((docPreviewSrc.match(/293 B/g) || []).length, 1);
  assert.match(modelCfgSrc, /stripDuplicateVatMentionFromFooter/);
  assert.match(pdfSrc, /stripDuplicateVatMentionFromFooter/);
  assert.equal((pdfSrc.match(/293 B/g) || []).length, 1);
});
