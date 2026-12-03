export interface FaqItem {
  q: string;
  a: string;
}

export const HOME_FAQS: FaqItem[] = [
  {
    q: "Pourquoi payer alors que d'autres outils sont gratuits ?",
    a: "Avec l'offre gratuite Starter, vous avez déjà les devis, factures, avoirs et clients en illimité, la recherche SIRET, le catalogue, le suivi des statuts, la signature en ligne des devis, le livre des recettes + export CSV, l'estimation URSSAF, la jauge TVA, la relance manuelle en 1 clic et 10 demandes IA web par mois, sans mention « Créée avec Bylz » et sans carte bancaire. Les formules Solo (50 €/an ou 8,90 €/mois) et Pro (80 €/an ou 12,90 €/mois) ajoutent les relances automatiques J+7/J+14/J+30, l'import PDF, plus de demandes IA (50/mois ou illimité), le support e-mail sous 24 h ouvrées, puis WhatsApp et le paiement par carte Stripe Connect en Pro.",
  },
  {
    q: "Puis-je utiliser Bylz gratuitement ?",
    a: "Oui. L'offre Starter est gratuite sans limite de durée avec devis, factures, avoirs et clients illimités, estimation URSSAF, jauge TVA, livre des recettes + export CSV, relance manuelle en 1 clic et 10 demandes d'assistant IA web par mois. Aucune carte bancaire n'est demandée.",
  },
  {
    q: "Que comprend l'assistant IA Bylz Copilot ?",
    a: "L'assistant IA dans l'application web est accessible dès l'offre gratuite Starter (10 demandes/mois), passe à 50 demandes/mois avec Solo (50 €/an ou 8,90 €/mois) et devient illimité avec l'offre Pro (80 €/an ou 12,90 €/mois), qui inclut aussi WhatsApp (messages texte et notes vocales). Il crée et modifie vos brouillons de devis et de factures et répond à vos questions sur votre chiffre d'affaires encaissé, vos factures en attente et votre estimation URSSAF.",
  },
  {
    q: "Comment fonctionne l'estimation des cotisations URSSAF ?",
    a: "Bylz applique les taux officiels 2026 selon la nature de votre activité (services BNC, prestations BIC ou vente) pour vous donner une estimation indicative de vos cotisations sociales avant vos déclarations.",
  },
  {
    q: "Que se passe-t-il si j'approche du seuil de TVA ?",
    a: "Une jauge suit votre chiffre d'affaires cumulé par rapport aux seuils de franchise en base de TVA 2026 (37 500 € en services, 85 000 € en vente) et vous alerte avant tout dépassement.",
  },
  {
    q: "Où sont hébergées mes données ?",
    a: "Votre base de données et vos factures sont hébergées en Europe (infrastructure AWS Supabase, région eu-west-2). Les sous-traitants techniques (hébergement web, paiements Stripe, e-mails transactionnels et API WhatsApp/IA) sont encadrés par des clauses contractuelles RGPD.",
  },
  {
    q: "Puis-je résilier mon abonnement à tout moment ?",
    a: "Oui, sans engagement. Vous pouvez changer de formule ou résilier votre abonnement payant en un clic depuis vos paramètres, tout en conservant l'accès à vos documents.",
  },
];

export const FAQS_LIST: FaqItem[] = [
  {
    q: "Comment Bylz prépare la facturation électronique ?",
    a: "Factures Factur-X générées et validées, transmission via partenaire en cours d'activation.",
  },
  {
    q: "Puis-je utiliser Bylz gratuitement ?",
    a: "Absolument. Notre formule gratuite Starter est permanente, avec devis, factures, avoirs et clients illimités, estimation URSSAF, jauge TVA, livre des recettes CSV et 10 demandes IA web par mois, sans carte bancaire.",
  },
  {
    q: "Comment fonctionne le calcul des cotisations URSSAF ?",
    a: "Bylz applique les barèmes officiels 2026 selon la nature de votre activité (services BNC, prestations BIC ou vente) pour fournir une estimation indicative de vos cotisations sociales.",
  },
  {
    q: "Où sont hébergées mes données ?",
    a: "Votre base de données et vos factures sont hébergées en Europe chez Supabase (infrastructure AWS), avec sauvegardes quotidiennes.",
  },
  {
    q: "Puis-je importer mes anciennes factures ?",
    a: "Tout à fait. À partir de l'offre Solo (50 €/an), Bylz dispose d'un outil d'import PDF pour reconstituer votre historique et vos plafonds sans repartir de zéro.",
  },
  {
    q: "Que se passe-t-il si je dépasse le seuil de franchise de TVA ?",
    a: "Une alerte vous prévient dès que vous approchez des seuils légaux 2026 (37 500 € en services, 85 000 € en vente). L'application vous guide ensuite pour basculer facilement en facturation avec TVA sans risque de pénalité fiscale.",
  },
  {
    q: "Y a-t-il un engagement de durée ?",
    a: "Aucun. Toutes nos offres payantes sont sans engagement. Vous pouvez changer de formule ou résilier à tout moment d'un simple clic depuis vos paramètres.",
  },
  {
    q: "Mes factures sont-elles valables en cas de contrôle fiscal ?",
    a: "Oui. Bylz génère des pièces avec numérotation chronologique séquentielle sans rupture et tient votre livre chronologique des recettes.",
  },
];
