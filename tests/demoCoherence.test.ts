import test from "node:test";
import assert from "node:assert/strict";
import { getDemoDashboardMetrics } from "../src/lib/demoMetrics.ts";
import { calculateCotisations } from "../src/lib/fiscal/cotisations.ts";
import { VAT_THRESHOLDS_2026, URSSAF_RATES_2026 } from "../src/lib/constants.ts";

test("Cohérence mathématique et fiscale de la démo /essai (P-15)", async (t) => {
  const fixedDate = new Date(2026, 10, 15); // 15 novembre 2026
  const metrics = getDemoDashboardMetrics(fixedDate);

  await t.test("Cotisations URSSAF : 4 250 € en BNC SSI (taux 25,6 %) donne 1 088,00 €", () => {
    // Calcul de référence officiel
    const officialCalc = calculateCotisations(4250, "bnc_ssi");
    assert.equal(officialCalc.ratePercent, 25.6);
    assert.equal(officialCalc.cotisations, 1088.0);

    // Les métriques de la démo doivent matcher exactement le moteur officiel
    assert.equal(metrics.caEncaisse, 4250);
    assert.equal(metrics.cotisationsUrssaf, 1088.0);
    assert.equal(metrics.urssafRatePercent, 25.6);
    assert.equal(metrics.urssafRateLabel, "25,6 %");
    assert.notEqual(
      metrics.cotisationsUrssaf,
      981.75,
      "L'ancien chiffre erroné de 981,75 € ne doit plus jamais être affiché"
    );
  });

  await t.test("Bénéfice fiscal et Net estimé : cohérence avec l'abattement BNC 34%", () => {
    // Abattement BNC = 34% -> Bénéfice imposable = 66% de 4 250 = 2 805,00 €
    assert.equal(metrics.beneficeFiscal, 2805.0);
    assert.equal(metrics.abattementPercent, 34);

    // Net estimé avant impôt = CA (4 250) - Cotisations (1 088) = 3 162,00 €
    assert.equal(metrics.netEstime, 3162.0);
  });

  await t.test("Jauge de TVA : calculée sur le CA cumulé annuel et non sur le CA mensuel isolé", () => {
    // Somme des 5 mois de la démo : 1800 + 2400 + 2900 + 3400 + 4250 = 14 750 €
    const expectedCumulative = 1800 + 2400 + 2900 + 3400 + 4250;
    assert.equal(metrics.cumulativeAnnualCa, expectedCumulative);
    assert.equal(metrics.cumulativeAnnualCa, 14750);

    // Seuil de franchise de base en prestations (37 500 €)
    const baseThreshold = VAT_THRESHOLDS_2026.services.base;
    assert.equal(metrics.vatThreshold, baseThreshold);

    // Reste avant franchise = 37 500 - 14 750 = 22 750 €
    assert.equal(metrics.vatRemaining, baseThreshold - expectedCumulative);
    assert.equal(metrics.vatRemaining, 22750);

    // Pourcentage de la jauge = 14 750 / 37 500 * 100 = 39.3%
    // (L'ancien calcul mensuel 4250 / 37500 donnait 11.3% ou 10.8%)
    assert.equal(metrics.vatGaugePct, 39.3);
    assert.ok(
      metrics.vatGaugePct > 20,
      "La jauge doit refléter le cumul annuel (~39%), pas le mois isolé (~11%)"
    );
  });

  await t.test("Mois et dates dynamiques : reflètent le mois en cours et l'échéance URSSAF", () => {
    assert.equal(metrics.currentMonthLabel, "Novembre");
    assert.equal(metrics.currentYear, 2026);
    assert.equal(metrics.monthlyCa.length, 5);
    // Le dernier élément doit être le mois en cours
    assert.equal(metrics.monthlyCa[4].current, true);
    assert.equal(metrics.monthlyCa[4].month, "Nov.");
    assert.equal(metrics.monthlyCa[4].ca, 4250);

    // Échéance URSSAF pour novembre : dernier jour de décembre
    assert.match(metrics.urssafDueDateLabel, /31 déc/i);
  });
});
