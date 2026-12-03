import test from "node:test";
import assert from "node:assert/strict";
import { parseRechercheEntreprisesResult } from "../src/lib/siretLookup.ts";
import { deduceStructureFromJuridique } from "../src/lib/onboarding.ts";
import {
  getDefaultUrssafOption,
  isCompanyUrssafExempt,
  isSocietyStructure,
  shouldSendUrssafReminder,
  toDbUrssafFrequency,
} from "../src/lib/urssafChoice.ts";

const MON_AUTO_SIREN_RESPONSE = {
  results: [
    {
      siren: "849578943",
      nom_complet: "MON AUTO",
      etat_administratif: "A",
      nature_juridique: "5499",
      activite_principale: "45.11Z",
      siege: {
        siret: "84957894300029",
        adresse: "113 AVENUE JEAN MERMOZ 33320 EYSINES",
        code_postal: "33320",
        libelle_commune: "EYSINES",
        activite_principale: "45.11Z",
        etat_administratif: "A",
        est_siege: true,
      },
      // Même si l'API renvoie d'abord un ancien établissement fermé en matching_etablissements[0]
      matching_etablissements: [
        {
          siret: "84957894300011",
          adresse: "26 AVENUE GUSTAVE EIFFEL 33700 MERIGNAC",
          code_postal: "33700",
          libelle_commune: "MERIGNAC",
          activite_principale: "45.11Z",
          etat_administratif: "F",
          est_siege: false,
        },
        {
          siret: "84957894300029",
          adresse: "113 AVENUE JEAN MERMOZ 33320 EYSINES",
          code_postal: "33320",
          libelle_commune: "EYSINES",
          activite_principale: "45.11Z",
          etat_administratif: "A",
          est_siege: true,
        },
      ],
    },
  ],
};

test("SIRET lookup : MON AUTO (SIREN 849578943) sélectionne le siège actif sans alerte établissement fermé", () => {
  const bySiren = parseRechercheEntreprisesResult(MON_AUTO_SIREN_RESPONSE, "849578943");
  assert.ok(bySiren);
  assert.equal(bySiren.legal_name, "MON AUTO");
  assert.equal(bySiren.siret, "84957894300029");
  assert.equal(bySiren.address, "113 AVENUE JEAN MERMOZ 33320 EYSINES");
  assert.equal(bySiren.active, true);
  assert.equal(bySiren.legal_unit_active, true);
  assert.equal(bySiren.categorie_juridique, "5499");
  assert.equal(bySiren.active_siege, null);

  const byActiveSiret = parseRechercheEntreprisesResult(MON_AUTO_SIREN_RESPONSE, "84957894300029");
  assert.ok(byActiveSiret);
  assert.equal(byActiveSiret.siret, "84957894300029");
  assert.equal(byActiveSiret.active, true);
  assert.equal(byActiveSiret.active_siege, null);
});

test("SIRET lookup : saisir explicitement l'ancien établissement fermé remonte un avertissement non bloquant et propose le siège actif", () => {
  const byClosedSiret = parseRechercheEntreprisesResult(MON_AUTO_SIREN_RESPONSE, "84957894300011");
  assert.ok(byClosedSiret);
  assert.equal(byClosedSiret.siret, "84957894300011");
  assert.equal(byClosedSiret.active, false);
  assert.equal(byClosedSiret.legal_unit_active, true);
  assert.ok(byClosedSiret.active_siege);
  assert.equal(byClosedSiret.active_siege.siret, "84957894300029");
  assert.equal(byClosedSiret.active_siege.address, "113 AVENUE JEAN MERMOZ 33320 EYSINES");
});

test("SIRET lookup : forme juridique INSEE et option URSSAF pour sociétés vs micro-entreprises", () => {
  assert.equal(deduceStructureFromJuridique("5499"), "sarl");
  assert.equal(deduceStructureFromJuridique("5498"), "eurl");
  assert.equal(deduceStructureFromJuridique("5710"), "sas");
  assert.equal(deduceStructureFromJuridique("5720"), "sasu");
  assert.equal(deduceStructureFromJuridique("5599"), "sas");
  assert.equal(deduceStructureFromJuridique("1000"), "micro");

  // Pré-sélection URSSAF
  assert.equal(isSocietyStructure("sarl"), true);
  assert.equal(getDefaultUrssafOption("sarl"), "not_concerned");
  assert.equal(getDefaultUrssafOption("sasu"), "not_concerned");
  assert.equal(getDefaultUrssafOption("micro"), "monthly");

  // Mapping vers enum PostgreSQL existant sans migration SQL
  assert.equal(toDbUrssafFrequency("not_concerned"), "quarterly");
  assert.equal(toDbUrssafFrequency("monthly"), "monthly");
  assert.equal(toDbUrssafFrequency("quarterly"), "quarterly");

  // Exemption URSSAF (société vs micro)
  assert.equal(
    isCompanyUrssafExempt({ id: "comp-sarl", structure: "sarl", urssaf_frequency: "quarterly" }),
    true
  );
  assert.equal(
    isCompanyUrssafExempt({ id: "comp-micro", structure: "micro", urssaf_frequency: "monthly" }),
    false
  );
});

test("Garde email URSSAF : ignore les sociétés non concernées", () => {
  assert.equal(shouldSendUrssafReminder({ structure: "sarl", isUrssafExempt: true }), false);
  assert.equal(shouldSendUrssafReminder({ structure: "sasu" }), false);
  assert.equal(shouldSendUrssafReminder({ structure: "micro", isUrssafExempt: false }), true);
});
