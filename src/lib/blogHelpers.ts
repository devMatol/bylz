export interface OfficialSource {
  label: string;
  url: string;
}

const SOURCE_FACTURATION_ELECTRONIQUE: OfficialSource = {
  label: "impots.gouv.fr : Je passe à la facturation électronique",
  url: "https://www.impots.gouv.fr/professionnel/je-passe-la-facturation-electronique",
};

const SOURCE_MENTIONS_FACTURE: OfficialSource = {
  label: "Service-Public Entreprendre : Mentions obligatoires sur une facture",
  url: "https://entreprendre.service-public.gouv.fr/vosdroits/F31808",
};

const SOURCE_FRANCHISE_TVA: OfficialSource = {
  label: "Service-Public Entreprendre : Franchise en base de TVA",
  url: "https://entreprendre.service-public.gouv.fr/vosdroits/F21746",
};

const SOURCE_REGIME_MICRO: OfficialSource = {
  label: "Service-Public Entreprendre : Régime fiscal de la micro-entreprise",
  url: "https://entreprendre.service-public.gouv.fr/vosdroits/F23267",
};

const SOURCE_URSSAF_AUTOENTREPRENEUR: OfficialSource = {
  label: "URSSAF Auto-entrepreneur : Portail officiel des déclarations et cotisations",
  url: "https://www.autoentrepreneur.urssaf.fr",
};

export const OFFICIAL_SOURCES_BY_SLUG: Record<string, OfficialSource[]> = {
  "reforme-factur-x-2026-auto-entrepreneurs": [SOURCE_FACTURATION_ELECTRONIQUE],
  "factur-x-2026-auto-entrepreneur": [SOURCE_FACTURATION_ELECTRONIQUE],
  "obligation-facturation-electronique-auto-entrepreneur": [SOURCE_FACTURATION_ELECTRONIQUE],
  "facture-electronique-obligatoire-2026-guide-de-transition-pour-micro-entrepreneur": [
    SOURCE_FACTURATION_ELECTRONIQUE,
  ],
  "franchise-tva-2026-seuils-et-regles": [SOURCE_FRANCHISE_TVA],
  "autoliquidation-tva-btp-sous-traitance-micro-entreprise": [
    SOURCE_FRANCHISE_TVA,
    SOURCE_MENTIONS_FACTURE,
  ],
  "calcul-cotisations-urssaf-bnc-bic": [
    SOURCE_REGIME_MICRO,
    SOURCE_URSSAF_AUTOENTREPRENEUR,
  ],
  "automatiser-declaration-urssaf-auto-entrepreneur": [
    SOURCE_URSSAF_AUTOENTREPRENEUR,
    SOURCE_REGIME_MICRO,
  ],
  "guide-bylz-2026-fiscalite-micro-entreprise": [
    SOURCE_REGIME_MICRO,
    SOURCE_FRANCHISE_TVA,
    SOURCE_FACTURATION_ELECTRONIQUE,
  ],
  "modele-facture-auto-entrepreneur-gratuit": [
    SOURCE_MENTIONS_FACTURE,
    SOURCE_FRANCHISE_TVA,
  ],
  "mentions-obligatoires-sur-facture-d-auto-entrepreneur-guide-de-conformite": [
    SOURCE_MENTIONS_FACTURE,
    SOURCE_FRANCHISE_TVA,
  ],
  "devis-facture-artisan-batiment-risques": [SOURCE_MENTIONS_FACTURE],
  "facturation-artisan-batiment-decennale": [SOURCE_MENTIONS_FACTURE],
  "facturation-developpeur-freelance-tjm": [
    SOURCE_MENTIONS_FACTURE,
    SOURCE_FRANCHISE_TVA,
  ],
  "logiciel-facturation-micro-entrepreneur-2026": [
    SOURCE_MENTIONS_FACTURE,
    SOURCE_FACTURATION_ELECTRONIQUE,
  ],
  "meilleur-logiciel-devis-facture-auto-entrepreneur-guide-de-selection-2024": [
    SOURCE_MENTIONS_FACTURE,
    SOURCE_FACTURATION_ELECTRONIQUE,
  ],
};

export function getOfficialSourcesForArticle(
  slug: string,
  explicitSources?: OfficialSource[] | null
): OfficialSource[] {
  if (Array.isArray(explicitSources) && explicitSources.length > 0) {
    return explicitSources.filter((s) => Boolean(s?.label && s?.url));
  }
  return OFFICIAL_SOURCES_BY_SLUG[slug] || [];
}

export function normalizeBlogCategory(category?: string | null): string {
  const cleaned = (category || "").trim();
  if (!cleaned) return "Fiscalité & Gestion";
  const lower = cleaned.toLowerCase();
  if (lower === "facturation & devis" || lower === "devis & facturation") {
    return "Devis & Facturation";
  }
  return cleaned;
}

export function normalizeBlogAuthor(author?: string | null): string {
  const cleaned = (author || "").trim();
  if (!cleaned) return "L'équipe Bylz";
  const lower = cleaned.toLowerCase();
  if (
    lower === "équipe fiscale bylz" ||
    lower === "equipe fiscale bylz" ||
    lower === "équipe bylz" ||
    lower === "equipe bylz"
  ) {
    return "L'équipe Bylz";
  }
  return cleaned;
}

export function formatFrenchLongDate(isoOrDate?: string | null): string | null {
  if (!isoOrDate) return null;
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(parsed);
}

/**
 * Nettoie à l'affichage / au prérendu les anciennes tournures issues de la base
 * qui contiennent des allégations non autorisées ou des mentions d'expertise fiscale,
 * sans modifier la base de données.
 */
export function sanitizeLegacyBlogHtml(html: string): string {
  if (!html) return "";
  return html
    .replace(/💡\s*L'avis de l'expert fiscal Bylz\s*:/gi, "À retenir :")
    .replace(/💡\s*L'avis de l'expert Bylz\s*:/gi, "À retenir :")
    .replace(/certifiés?\s+Factur-X/gi, "préparés pour le format Factur-X")
    .replace(/certifiée?\s+Factur-X/gi, "préparée pour le format Factur-X")
    .replace(/conformes?\s+(?:au\s+format\s+)?Factur-X/gi, "adaptées au format Factur-X")
    .replace(/Factur-X\s+2026\s+[n]atif/gi, "format Factur-X 2026 en préparation")
    .replace(/Factur-X\s+[n]atif/gi, "format Factur-X en préparation")
    .replace(/[Gg]énération\s+[n]ative/gi, (m) => (m[0] === "G" ? "Préparation" : "préparation"))
    .replace(/[Nn]atif\s+et\s+mis\s+à\s+jour\s+automatiquement\s+selon\s+les\s+normes?/gi, "Mis à jour selon les règles")
    .replace(/[n]atif\s+et\s+mise\s+à\s+jour\s+réglementaire/gi, "structuré et mis à jour")
    .replace(/[n]atif\s*\(PDF\s*\+\s*XML\s*réglementaire/gi, "structuré (PDF + XML réglementaire")
    .replace(/garant[i]t\s+l'intégrité,\s*l'authenticité/gi, "assure la traçabilité")
    .replace(/\b\d+(?:,\d+)?\s*€\s*par\s*(?:facture|mention)\b/gi, "les pénalités prévues par le CGI")
    .replace(/\bdes sanctions administratives\b/gi, "des pénalités")
    .replace(/\bXML Factur-X certifiés\b/gi, "XML Factur-X en préparation")
    .replace(/\bcertifié NF 525\b/gi, "conforme aux mentions légales")
    .replace(/exactement\s+le\s+montant/gi, "une estimation du montant");
}
