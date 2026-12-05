import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import {
  factpulseFetchWithAuth,
  redactFactPulseSecrets,
  resolveCompanyFactPulseClientUid,
} from "../_shared/factpulse-client.ts";
import { logEdgeFunctionError } from "../_shared/log-error.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const adminSupabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
);

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Contrôle plan Solo / Pro (Lot 17 : l'import d'anciennes factures PDF est réservé à Solo et Pro)
    const authHeader = req.headers.get("Authorization") ?? "";
    const tokenJwt = authHeader.replace("Bearer ", "").trim();
    if (!tokenJwt) {
      return new Response(
        JSON.stringify({ error: "Authentification requise." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const { data: userData, error: userErr } = await adminSupabase.auth.getUser(tokenJwt);
    if (userErr || !userData?.user) {
      return new Response(
        JSON.stringify({ error: "Session invalide." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const { data: profile } = await adminSupabase
      .from("profiles")
      .select("plan, is_admin")
      .eq("id", userData.user.id)
      .maybeSingle();
    const userPlan = profile?.plan || "starter";
    const isStarterBlocked = userPlan === "starter";
    const allowed = !isStarterBlocked && (
      userPlan === "solo" || userPlan === "pro" || userPlan === "unlimited" || userPlan === "admin" || profile?.is_admin === true
    );
    if (!allowed) {
      return new Response(
        JSON.stringify({ error: "L'importation de factures PDF est disponible à partir de l'offre Solo (50 €/an)." }),
        { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const formData = await req.formData();
    const file = formData.get("file") as File;

    if (!file) {
      return new Response(
        JSON.stringify({ error: "Aucun fichier PDF fourni." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: userCompany } = await adminSupabase
      .from("companies")
      .select("id, siren, siret, factpulse_client_uid")
      .eq("user_id", userData.user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    const companyClientUid = resolveCompanyFactPulseClientUid(
      userCompany,
      Deno.env.get("FACTPULSE_CLIENT_UID"),
      Deno.env.get("FACTPULSE_LEGACY_COMPANY_IDS")
    );

    if (!companyClientUid) {
      return new Response(
        JSON.stringify({
          error_code: "client_uid_missing",
          error: "Veuillez d'abord activer votre espace de réception FactPulse dans Paramètres > Conformité pour analyser ce PDF.",
        }),
        { status: 412, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const factPulseRes = await factpulseFetchWithAuth(
      "https://factpulse.fr/api/v1/processing/parse-facturx",
      { method: "POST" },
      {
        clientUid: companyClientUid,
        strictClientUid: true,
        rebuildBody: () => {
          const fd = new FormData();
          fd.append("file", file);
          return fd;
        },
      }
    );

    if (!factPulseRes.ok) {
      const errText = redactFactPulseSecrets(await factPulseRes.text().catch(() => ""));
      console.warn("FactPulse API Response Error:", errText);
      return new Response(
        JSON.stringify({ error: "Échec de l'analyse FactPulse", details: errText }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const data = await factPulseRes.json();

    return new Response(
      JSON.stringify({ success: true, parsed: data }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    const safeMsg = redactFactPulseSecrets(err?.message || "Erreur interne");
    console.error("Error in parse-pdf-factpulse:", safeMsg);
    await logEdgeFunctionError({ functionName: "parse-pdf-factpulse", err, req });
    return new Response(
      JSON.stringify({ error: safeMsg }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
