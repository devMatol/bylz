/**
 * Normalise un numéro de téléphone pour la recherche :
 * - Supprime espaces, points, tirets, parenthèses et barres obliques
 * - Unifie le préfixe France (+33 / 0033) avec le 0 national (ex: +33612345678 -> 0612345678)
 */
export function normalizePhoneForSearch(raw: string | null | undefined): string {
  if (!raw) return "";
  let cleaned = raw.trim().replace(/[\s.\-()/]+/g, "");
  if (cleaned.startsWith("0033")) {
    cleaned = "0" + cleaned.slice(4);
  } else if (cleaned.startsWith("+33")) {
    const rest = cleaned.slice(3);
    cleaned = rest.startsWith("0") ? rest : "0" + rest;
  } else if (cleaned.startsWith("33") && cleaned.length === 11) {
    cleaned = "0" + cleaned.slice(2);
  }
  return cleaned.replace(/[^0-9+]/g, "");
}

/**
 * Retourne vrai si la requête ressemble à un début ou numéro de téléphone
 * et correspond au numéro stocké du client.
 */
export function phoneMatchesQuery(
  clientPhone: string | null | undefined,
  query: string
): boolean {
  const normQuery = normalizePhoneForSearch(query);
  if (!normQuery || !/\d/.test(normQuery)) return false;
  const normClient = normalizePhoneForSearch(clientPhone);
  if (!normClient) return false;
  return normClient.includes(normQuery);
}

/**
 * Formate proprement un numéro français à 10 chiffres (06 12 34 56 78),
 * sinon renvoie la chaîne nettoyée telle quelle.
 */
export function formatPhoneDisplay(raw: string | null | undefined): string {
  if (!raw) return "";
  const norm = normalizePhoneForSearch(raw);
  if (/^0\d{9}$/.test(norm)) {
    return norm.replace(/(\d{2})(?=\d)/g, "$1 ").trim();
  }
  return raw.trim();
}
