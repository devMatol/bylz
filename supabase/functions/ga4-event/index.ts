import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { sendGa4Event } from "../_shared/ga4.ts";
import { logEdgeFunctionError } from "../_shared/log-error.ts";

/**
 * GA4 Event Edge Function (Server-Side Tracking)
 *
 * Déclenchement prévu :
 * 1. Webhook Base de Données Supabase sur INSERT auth.users
 * 2. Appel direct sécurisé lors de la validation finale de création de compte
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      },
    });
  }

  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  try {
    const body = await req.json();

    // 1. Détection Webhook Supabase Auth (INSERT sur table auth.users)
    if (body?.table === "users" && body?.type === "INSERT" && body?.record) {
      const user = body.record;
      const userRefused = user.raw_user_meta_data?.cookie_consent === "denied";
      const method = user.raw_app_meta_data?.provider || "email";

      await sendGa4Event({
        userId: user.id,
        userRefusedConsent: userRefused,
        event: {
          name: "sign_up",
          params: {
            method,
          },
        },
      });

      return Response.json({ success: true, processed: "auth_webhook_sign_up" });
    }

    // 2. Détection Appel Direct (Payload structuré pour sign_up)
    if (body?.event === "sign_up") {
      const { userId, method = "email", cookieConsent } = body;
      const userRefused = cookieConsent === "denied";

      await sendGa4Event({
        userId,
        userRefusedConsent: userRefused,
        event: {
          name: "sign_up",
          params: {
            method,
          },
        },
      });

      return Response.json({ success: true, processed: "direct_sign_up" });
    }

    return Response.json({ ignored: true, reason: "unknown_event_format" });
  } catch (error: any) {
    console.error("[ga4-event] Erreur de traitement :", error);
    await logEdgeFunctionError({ functionName: "ga4-event", err: error, req });
    return Response.json({ error: error.message }, { status: 500 });
  }
});
