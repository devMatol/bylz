export interface FaqItem {
  q: string;
  a: string;
}

export const HOME_FAQS: FaqItem[] = [
  {
    q: "Pourquoi payer alors que d'autres outils sont gratuits ?",
    a: "Bylz ne remplace pas une plateforme de réception de factures électroniques. En revanche, il gère tout le reste de votre activité au même endroit : devis, factures, clients, catalogue, suivi, relances, livre des recettes, estimation des cotisations URSSAF et seuil de TVA. Une offre gratuite Starter (jusqu'à 3 factures par mois et 3 clients actifs, sans carte bancaire) existe pour démarrer. Les formules illimitées Solo (50 €/an ou 8,90 €/mois) et Pro (80 €/an ou 12,90 €/mois, avec paiement en ligne par carte et assistant IA) sont affichées nettes, sans TVA en plus (art. 293 B du CGI).",
  },
  {
    q: "Puis-je utiliser Bylz gratuitement ?",
    a: "Oui. L'offre Starter est gratuite sans limite de durée jusqu'à 3 factures par mois et 3 clients actifs. Aucune carte bancaire n'est demandée pour démarrer.",
  },
  {
    q: "Que comprend l'assistant IA Bylz Copilot ?",
    a: "Disponible dans l'offre Pro (80 €/an ou 12,90 €/mois), l'assistant IA fonctionne dans l'application web et par WhatsApp (messages texte et notes vocales). Il crée et modifie vos brouillons de devis et de factures, et vous permet de consulter votre chiffre d'affaires encaissé, vos factures en attente et une estimation indicative de vos cotisations URSSAF.",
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
    a: "Absolument. Notre formule gratuite est permanente jusqu'à 3 factures par mois. Vous n'avez pas besoin de renseigner de carte bancaire pour démarrer.",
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
    a: "Tout à fait. Bylz dispose d'un outil d'import qui analyse vos anciens fichiers PDF ou tableurs pour reconstituer votre historique sans repartir de zéro.",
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
