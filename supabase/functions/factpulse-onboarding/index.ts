import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { requireOperator } from "../_shared/require-operator.ts";
import { handleFactPulseOnboardingRequest } from "../_shared/factpulse-onboarding-handler.ts";
import { logEdgeFunctionError } from "../_shared/log-error.ts";

serve(async (req) => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const adminClient = createClient(supabaseUrl, supabaseServiceKey);

  try {
    return await handleFactPulseOnboardingRequest(req, {
      adminClient,
      checkOperator: requireOperator,
    });
  } catch (err: any) {
    console.error("Erreur factpulse-onboarding:", err);
    await logEdgeFunctionError({
      functionName: "factpulse-onboarding",
      source: "factpulse_onboarding",
      severity: "critical",
      err,
      req,
    });
    return new Response(
      JSON.stringify({ success: false, error: err?.message || "Erreur interne" }),
      {
        status: 500,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Content-Type": "application/json",
        },
      }
    );
  }
});
