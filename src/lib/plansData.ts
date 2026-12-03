/**
 * Source unique de vérité pour les plans tarifaires et fonctionnalités Bylz.
 * Utilisé par :
 * - LandingPage (/, sections tarifs et aperçu)
 * - PricingPage (/tarifs et matrice comparative)
 * - GuestEditorPage (/essai et modale de conversion)
 * - UpgradeModal (modale d'abonnement interne)
 * - Balises meta, JSON-LD et scripts de pré-rendu
 */

import { isWhatsAppStarterEnabled } from "./planLimits.ts";

export interface PlanPricing {
  annualTotal: number;
  monthlyPrice: number;
  annualMonthlyEquiv: number;
  annualMonthlyEquivFormatted: string;
  discountBadgePercent: number;
  vatMention: string;
  annualSavings: number;
  annualSavingsFormatted: string;
}

export interface PlanData {
  id: "starter" | "solo" | "pro";
  name: string;
  badge?: string;
  recommended?: boolean;
  description: string;
  pricing: PlanPricing;
  features: string[];
}

export interface FeatureMatrixItem {
  name: string;
  starter: string | boolean;
  solo: string | boolean;
  pro: string | boolean;
  hint?: string;
}

export interface FeatureMatrixCategory {
  category: string;
  features: FeatureMatrixItem[];
}

export const VAT_MENTION_FRANCHISE = "TVA non applicable, art. 293 B du CGI";

/**
 * Tarifs et caractéristiques des 3 formules Bylz
 */
export const PLANS_DATA: Record<"starter" | "solo" | "pro", PlanData> = {
  starter: {
    id: "starter",
    name: "Starter",
    description: "L'essentiel illimité pour facturer et suivre votre micro-entreprise gratuitement",
    pricing: {
      annualTotal: 0,
      monthlyPrice: 0,
      annualMonthlyEquiv: 0,
      annualMonthlyEquivFormatted: "0 €",
      discountBadgePercent: 0,
      vatMention: VAT_MENTION_FRANCHISE,
      annualSavings: 0,
      annualSavingsFormatted: "0 €",
    },
    get features(): string[] {
      const items = [
        "Devis, factures, avoirs et clients illimités",
        "Recherche SIRET, catalogue, suivi des statuts et signature en ligne",
        "Export PDF sans mention « Créée avec Bylz »",
        "Livre des recettes + export CSV, estimation URSSAF et jauge TVA",
        "Relance manuelle en 1 clic",
        "Assistant IA web limité à 10 demandes par mois",
      ];
      if (isWhatsAppStarterEnabled()) {
        items.push("3 documents créés via WhatsApp par mois");
      }
      return items;
    },
  },
  solo: {
    id: "solo",
    name: "Solo",
    badge: "RECOMMANDÉ INDÉPENDANTS",
    recommended: true,
    description: "Automatisation des relances, import PDF et assistant IA web étendu",
    pricing: {
      annualTotal: 50,
      monthlyPrice: 8.9,
      annualMonthlyEquiv: 4.17,
      annualMonthlyEquivFormatted: "4,17 €",
      discountBadgePercent: 53,
      vatMention: VAT_MENTION_FRANCHISE,
      annualSavings: 56.8,
      annualSavingsFormatted: "56,80 €",
    },
    features: [
      "Toutes les fonctionnalités Starter incluses",
      "Relances automatiques par e-mail (J+7, J+14, J+30)",
      "Importation d'anciennes factures PDF",
      "Assistant IA web : 50 demandes par mois",
      "Réponse par e-mail sous 24 h ouvrées",
    ],
  },
  pro: {
    id: "pro",
    name: "Pro",
    description: "Assistant IA illimité web et WhatsApp, paiement en ligne par carte",
    pricing: {
      annualTotal: 80,
      monthlyPrice: 12.9,
      annualMonthlyEquiv: 6.67,
      annualMonthlyEquivFormatted: "6,67 €",
      discountBadgePercent: 48,
      vatMention: VAT_MENTION_FRANCHISE,
      annualSavings: 74.8,
      annualSavingsFormatted: "74,80 €",
    },
    features: [
      "Toutes les fonctionnalités Solo incluses",
      "Assistant IA web illimité",
      "Assistant sur WhatsApp (texte et vocal)",
      "Paiement en ligne par carte (Stripe Connect)",
      "Multi-entreprises sous un seul compte",
    ],
  },
};

/**
 * Matrice comparative détaillée des fonctionnalités pour /tarifs
 */
export const FEATURE_MATRIX: FeatureMatrixCategory[] = [
  {
    category: "Facturation & Clients",
    features: [
      {
        name: "Devis, factures et avoirs",
        starter: "Illimités",
        solo: "Illimités",
        pro: "Illimités",
      },
      {
        name: "Nombre de clients actifs",
        starter: "Illimités",
        solo: "Illimités",
        pro: "Illimités",
      },
      {
        name: "PDF avec mentions légales (sans « Créée avec Bylz »)",
        starter: true,
        solo: true,
        pro: true,
      },
      {
        name: "Recherche SIRET, catalogue et suivi des statuts",
        starter: true,
        solo: true,
        pro: true,
      },
      {
        name: "Signature en ligne des devis",
        starter: true,
        solo: true,
        pro: true,
      },
      {
        name: "Facturation électronique Factur-X",
        starter: true,
        solo: true,
        pro: true,
        hint: "Mentions obligatoires 2026 prêtes aujourd'hui, standard Factur-X en préparation",
      },
    ],
  },
  {
    category: "Pilotage Fiscal & Cotisations",
    features: [
      {
        name: "Estimation des cotisations URSSAF (BNC / BIC 2026)",
        starter: true,
        solo: true,
        pro: true,
      },
      {
        name: "Jauge et suivi des seuils de TVA (37 500 € / 85 000 €)",
        starter: true,
        solo: true,
        pro: true,
      },
      {
        name: "Livre chronologique des recettes & export CSV",
        starter: true,
        solo: true,
        pro: true,
      },
      {
        name: "Saisie du Chiffre d'Affaires antérieur",
        starter: true,
        solo: true,
        pro: true,
      },
    ],
  },
  {
    category: "Relances, Assistant IA & Paiements",
    features: [
      {
        name: "Relance manuelle d'impayé en 1 clic",
        starter: true,
        solo: true,
        pro: true,
      },
      {
        name: "Relances automatiques par e-mail (J+7, J+14, J+30)",
        starter: false,
        solo: true,
        pro: true,
      },
      {
        name: "Importation d'anciennes factures PDF",
        starter: false,
        solo: true,
        pro: true,
      },
      {
        name: "Assistant IA dans l'application web",
        starter: "10 demandes / mois",
        solo: "50 demandes / mois",
        pro: "Illimité",
      },
      {
        name: "Réponse par e-mail sous 24 h ouvrées",
        starter: false,
        solo: true,
        pro: true,
      },
      {
        name: "Assistant sur WhatsApp (texte et vocal)",
        get starter(): string | boolean {
          return isWhatsAppStarterEnabled() ? "3 / mois" : false;
        },
        solo: false,
        pro: true,
      },
      {
        name: "Paiement en ligne par carte (Stripe Connect)",
        starter: false,
        solo: false,
        pro: true,
      },
      {
        name: "Multi-entreprises sous un seul compte",
        starter: false,
        solo: false,
        pro: true,
      },
    ],
  },
];
