import test from "node:test";
import assert from "node:assert/strict";
import { PLANS_DATA, FEATURE_MATRIX } from "../src/lib/plansData.ts";
import { DEFAULT_PLAN_LIMITS, isWhatsAppStarterEnabled, canUseFeature } from "../src/lib/planLimits.ts";

test("Cohérence Plan Starter (Lot 17) avec DEFAULT_PLAN_LIMITS", () => {
  const starter = PLANS_DATA.starter;
  const limits = DEFAULT_PLAN_LIMITS.starter;

  // Quotas Lot 17 : factures/devis/avoirs/clients illimités, IA web 10/mois
  assert.equal(limits.invoicesPerMonth, null);
  assert.equal(limits.maxClients, null);
  assert.equal(limits.aiWebRequestsPerMonth, 10);
  assert.equal(limits.whatsAppInvoicesPerMonth, isWhatsAppStarterEnabled() ? 3 : 0);

  // Fonctions incluses en Starter
  assert.equal(limits.fiscalDashboard, true);
  assert.equal(limits.manualReminders, true);
  assert.equal(limits.exports, true);

  // Fonctions Solo / Pro strictement bloquées en Starter
  assert.equal(limits.reminders, false);
  assert.equal(limits.pdfImport, false);
  assert.equal(limits.priorityEmailSupport, false);
  assert.equal(limits.paymentLinks, false);
  assert.equal(limits.multiCompany, false);

  // Vérifier les promesses Starter (aucune fonction Solo/Pro non incluse)
  for (const f of starter.features) {
    assert.doesNotMatch(f, /Relances? automatiques?/i, "Starter ne doit pas promettre les relances automatiques");
    assert.doesNotMatch(f, /Import/i, "Starter ne doit pas promettre l'import PDF");
    assert.doesNotMatch(f, /24\s*h/i, "Starter ne doit pas promettre la réponse sous 24 h ouvrées");
    assert.doesNotMatch(f, /Stripe/i, "Starter ne doit pas promettre Stripe Connect");
    assert.doesNotMatch(f, /Multi-entreprises/i, "Starter ne doit pas promettre le multi-entreprises");
    if (!isWhatsAppStarterEnabled()) {
      assert.doesNotMatch(f, /WhatsApp/i, "Starter ne doit pas annoncer WhatsApp tant que le drapeau est inactif");
    }
  }
  assert.equal(starter.features.some((f) => /10 demandes/i.test(f)), true);
  assert.equal(starter.features.some((f) => /sans mention « Créée avec Bylz »/i.test(f)), true);
});

test("Cohérence Plan Solo (Lot 17) avec DEFAULT_PLAN_LIMITS", () => {
  const solo = PLANS_DATA.solo;
  const limits = DEFAULT_PLAN_LIMITS.solo;

  // Quotas illimités + 50 requêtes IA web / mois
  assert.equal(limits.invoicesPerMonth, null);
  assert.equal(limits.maxClients, null);
  assert.equal(limits.aiWebRequestsPerMonth, 50);
  assert.equal(limits.whatsAppInvoicesPerMonth, 0);

  // Fonctions débloquées
  assert.equal(limits.fiscalDashboard, true);
  assert.equal(limits.manualReminders, true);
  assert.equal(limits.reminders, true);
  assert.equal(limits.exports, true);
  assert.equal(limits.pdfImport, true);
  assert.equal(limits.priorityEmailSupport, true);

  // Fonctions Pro strictement bloquées
  assert.equal(limits.paymentLinks, false);
  assert.equal(limits.multiCompany, false);

  // Vérifier qu'aucune fonction Pro n'est promise dans Solo
  for (const f of solo.features) {
    assert.doesNotMatch(f, /Stripe/i, "Solo ne doit pas promettre Stripe Connect");
    assert.doesNotMatch(f, /WhatsApp/i, "Solo ne doit pas promettre WhatsApp");
    assert.doesNotMatch(f, /Multi-entreprises/i, "Solo ne doit pas promettre le multi-entreprises");
  }
  assert.equal(solo.features.some((f) => /50 demandes/i.test(f)), true);
});

test("Cohérence Plan Pro (Lot 17) avec DEFAULT_PLAN_LIMITS", () => {
  const limits = DEFAULT_PLAN_LIMITS.pro;

  assert.equal(limits.invoicesPerMonth, null);
  assert.equal(limits.maxClients, null);
  assert.equal(limits.aiWebRequestsPerMonth, null);
  assert.equal(limits.whatsAppInvoicesPerMonth, null);
  assert.equal(limits.fiscalDashboard, true);
  assert.equal(limits.manualReminders, true);
  assert.equal(limits.reminders, true);
  assert.equal(limits.exports, true);
  assert.equal(limits.pdfImport, true);
  assert.equal(limits.priorityEmailSupport, true);
  assert.equal(limits.paymentLinks, true);
  assert.equal(limits.multiCompany, true);
});

test("canUseFeature applique correctement la grille Starter / Solo / Pro", () => {
  assert.equal(canUseFeature("starter", "fiscalDashboard"), true);
  assert.equal(canUseFeature("starter", "exports"), true);
  assert.equal(canUseFeature("starter", "manualReminders"), true);
  assert.equal(canUseFeature("starter", "aiWebRequestsPerMonth"), true);
  assert.equal(canUseFeature("starter", "reminders"), false);
  assert.equal(canUseFeature("starter", "pdfImport"), false);
  assert.equal(canUseFeature("starter", "paymentLinks"), false);

  assert.equal(canUseFeature("solo", "reminders"), true);
  assert.equal(canUseFeature("solo", "pdfImport"), true);
  assert.equal(canUseFeature("solo", "priorityEmailSupport"), true);
  assert.equal(canUseFeature("solo", "paymentLinks"), false);
  assert.equal(canUseFeature("solo", "multiCompany"), false);

  assert.equal(canUseFeature("pro", "paymentLinks"), true);
  assert.equal(canUseFeature("pro", "multiCompany"), true);
  assert.equal(canUseFeature("pro", "aiWebRequestsPerMonth"), true);
});

test("Drapeau VITE_WHATSAPP_STARTER_ENABLED : contrôle strict des annonces et quotas", () => {
  if (!isWhatsAppStarterEnabled()) {
    assert.equal(DEFAULT_PLAN_LIMITS.starter.whatsAppInvoicesPerMonth, 0);
    assert.equal(PLANS_DATA.starter.features.some((f) => /WhatsApp/i.test(f)), false);
  } else {
    assert.equal(DEFAULT_PLAN_LIMITS.starter.whatsAppInvoicesPerMonth, 3);
    assert.equal(PLANS_DATA.starter.features.some((f) => /WhatsApp/i.test(f)), true);
  }
});

test("Calcul mathématique exact des badges de réduction", () => {
  const solo = PLANS_DATA.solo.pricing;
  const pro = PLANS_DATA.pro.pricing;

  // Solo : (8.90 * 12 - 50) / (8.90 * 12) = 53.18% -> arrondi 53%
  const expectedSoloDiscount = Math.round(((solo.monthlyPrice * 12 - solo.annualTotal) / (solo.monthlyPrice * 12)) * 100);
  assert.equal(expectedSoloDiscount, 53);
  assert.equal(solo.discountBadgePercent, 53);

  // Pro : (12.90 * 12 - 80) / (12.90 * 12) = 48.32% -> arrondi 48%
  const expectedProDiscount = Math.round(((pro.monthlyPrice * 12 - pro.annualTotal) / (pro.monthlyPrice * 12)) * 100);
  assert.equal(expectedProDiscount, 48);
  assert.equal(pro.discountBadgePercent, 48);
  assert.notEqual(pro.discountBadgePercent, 53, "Pro ne doit jamais afficher -53%");
});

test("Absence stricte d'affirmations non codées dans les fonctionnalités et la matrice", () => {
  const allJson = JSON.stringify(FEATURE_MATRIX) + JSON.stringify(PLANS_DATA);

  // Fonctions inexistantes dans le code à proscrire
  assert.doesNotMatch(allJson, /expert-comptable/i, "Aucun accès expert-comptable ne doit être mentionné");
  assert.doesNotMatch(allJson, /télétransmission.*e-reporting/i, "Aucune télétransmission e-reporting ne doit être promise");
  assert.doesNotMatch(allJson, /synchronisation bancaire/i, "La synchronisation bancaire doit être absente des plans");
  assert.doesNotMatch(allJson, /support prioritaire/i, "Le support prioritaire non outillé doit être absent des plans");

  // Factur-X doit TOUJOURS comporter la mention 'en préparation'
  const facturxMatches = allJson.match(/factur-x/gi) || [];
  for (const _ of facturxMatches) {
    assert.match(allJson, /(?:Factur-X.*(?:en.*préparation|générées et validées)|transmission.*partenaire)/i);
  }
});

test("FEATURE_MATRIX échoue si une fonction verrouillée dans DEFAULT_PLAN_LIMITS est annoncée disponible", () => {
  for (const cat of FEATURE_MATRIX) {
    for (const item of cat.features) {
      // Starter ne peut jamais avoir de fonction réservée à Solo/Pro
      if (
        item.name.includes("Relances automatiques") ||
        item.name.includes("Importation") ||
        item.name.includes("24 h ouvrées") ||
        item.name.includes("Stripe Connect") ||
        item.name.includes("Multi-entreprises") ||
        (!isWhatsAppStarterEnabled() && item.name.includes("WhatsApp"))
      ) {
        assert.equal(
          item.starter,
          false,
          `Starter ne doit JAMAIS débloquer '${item.name}' selon DEFAULT_PLAN_LIMITS`
        );
      }

      // Solo ne peut jamais débloquer les fonctions réservées à Pro (Stripe Connect, Multi-entreprises, WhatsApp)
      if (
        item.name.includes("Stripe Connect") ||
        item.name.includes("Multi-entreprises") ||
        item.name.includes("WhatsApp")
      ) {
        assert.equal(
          item.solo,
          false,
          `Solo ne doit JAMAIS débloquer '${item.name}' selon DEFAULT_PLAN_LIMITS`
        );
      }

      // Quotas exacts de l'Assistant IA web
      if (item.name.includes("Assistant IA dans l'application web")) {
        assert.equal(item.starter, "10 demandes / mois");
        assert.equal(item.solo, "50 demandes / mois");
        assert.equal(item.pro, "Illimité");
      }
    }
  }
});
