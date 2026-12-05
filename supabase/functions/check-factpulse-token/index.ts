import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { getOrRefreshFactPulseToken, redactFactPulseSecrets } from "../_shared/factpulse-client.ts";
import { requireOperator, unauthorized } from "../_shared/require-operator.ts";
import { logEdgeFunctionError } from "../_shared/log-error.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  // Forces a refresh of the platform e-invoicing credential and writes the
  // shared status row: platform admins and the scheduler only.
  const operator = await requireOperator(req);
  if (!operator.allowed) return unauthorized(corsHeaders);

  try {
    let isValid = true;
    let lastError: string | null = null;

    try {
      // Force token verification & refresh
      await getOrRefreshFactPulseToken(true);
    } catch (err: any) {
      isValid = false;
      lastError = redactFactPulseSecrets(err?.message || "Erreur de connexion FactPulse");
      await logEdgeFunctionError({ functionName: "check-factpulse-token", err, req, severity: "critical" });
    }

    await supabase.from("factpulse_status").upsert({
      id: "default",
      token_valid: isValid,
      last_checked_at: new Date().toISOString(),
      last_error: lastError,
    });

    return new Response(
      JSON.stringify({ success: true, token_valid: isValid, last_error: lastError }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    await logEdgeFunctionError({ functionName: "check-factpulse-token", err, req, severity: "critical" });
    return new Response(
      JSON.stringify({ error: redactFactPulseSecrets(err?.message || "Erreur interne") }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
