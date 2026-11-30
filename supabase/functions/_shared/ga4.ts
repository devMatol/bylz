/**
 * GA4 Measurement Protocol Helper (Server-side tracking)
 *
 * Measurement ID: G-VQPRVC8HMJ
 * API Secret: Lu depuis Deno.env.get("GA4_API_SECRET") (jamais codé en dur)
 */

export const GA4_MEASUREMENT_ID = "G-VQPRVC8HMJ";

export interface Ga4EventPayload {
  name: string;
  params: Record<string, unknown>;
}

/**
 * Calcule un client_id pseudonyme déterministe à partir de l'identifiant utilisateur (userId)
 * sans jamais divulguer de données personnelles (PII : email, nom, numéro de téléphone).
 * Utilise un hachage SHA-256 salé côté serveur.
 */
export async function derivePseudonymousClientId(userId?: string | null): Promise<string> {
  if (!userId) {
    return crypto.randomUUID();
  }
  const data = new TextEncoder().encode(`bylz_ga4_salt_${userId}`);
  const hashBuf = await crypto.subtle.digest("SHA-256", data);
  const hashArr = Array.from(new Uint8Array(hashBuf));
  const hex = hashArr.map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 10)}.${hex.slice(10, 20)}`;
}

/**
 * Envoie un événement serveur au Measurement Protocol de Google Analytics 4.
 *
 * Respect du consentement (RGPD / CNIL / Consent Mode v2) :
 * - Si GA4_API_SECRET est absent, l'appel est ignoré sans générer d'erreur bloquante.
 * - Si le visiteur a explicitement refusé les cookies/traceurs (userRefusedConsent === true),
 *   aucun identifiant utilisateur ni traceur n'est envoyé : l'événement est totalement omis
 *   afin de garantir l'absence de traçage non consenti.
 */
export async function sendGa4Event({
  userId,
  userRefusedConsent = false,
  event,
}: {
  userId?: string | null;
  userRefusedConsent?: boolean;
  event: Ga4EventPayload;
}): Promise<boolean> {
  const apiSecret = Deno.env.get("GA4_API_SECRET");
  if (!apiSecret) {
    console.log(`[GA4 Measurement Protocol] GA4_API_SECRET non configuré. Événement ${event.name} ignoré.`);
    return false;
  }

  if (userRefusedConsent) {
    console.log(`[GA4 Measurement Protocol] Consentement analytics refusé par l'utilisateur. Événement ${event.name} omis.`);
    return false;
  }

  const clientId = await derivePseudonymousClientId(userId);
  const url = `https://www.google-analytics.com/mp/collect?measurement_id=${GA4_MEASUREMENT_ID}&api_secret=${apiSecret}`;

  const payload: Record<string, unknown> = {
    client_id: clientId,
    events: [
      {
        name: event.name,
        params: {
          engagement_time_msec: 100,
          ...event.params,
        },
      },
    ],
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      console.warn(`[GA4 Measurement Protocol] Erreur HTTP ${res.status} pour l'événement ${event.name}`);
      return false;
    }
    console.log(`[GA4 Measurement Protocol] Événement ${event.name} transmis avec succès (client_id: ${clientId})`);
    return true;
  } catch (err: unknown) {
    console.error(`[GA4 Measurement Protocol] Erreur réseau lors de l'envoi de ${event.name}:`, err);
    return false;
  }
}
