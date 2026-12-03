import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { getOrRefreshFactPulseToken } from "../_shared/factpulse-client.ts";
import { runInboundInvoiceBatch } from "../_shared/factpulse-inbound.ts";
import { requireOperator, unauthorized } from "../_shared/require-operator.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Protection stricte par CRON_SECRET (x-cron-secret), SERVICE_ROLE_KEY ou session admin plateforme
  const operator = await requireOperator(req);
  if (!operator.allowed) {
    return unauthorized(corsHeaders);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const adminClient = createClient(supabaseUrl, supabaseServiceKey);

  const body = await req.json().catch(() => ({}));
  const triggeredBy =
    typeof body?.triggeredBy === "string"
      ? body.triggeredBy
      : operator.userId
      ? "manual"
      : "cron";

  const summary = await runInboundInvoiceBatch({
    adminClient,
    getToken: async (clientUid) => {
      if (clientUid && clientUid !== Deno.env.get("FACTPULSE_CLIENT_UID")) {
        const username = Deno.env.get("FACTPULSE_USERNAME") || Deno.env.get("FACTPULSE_EMAIL");
        const password = Deno.env.get("FACTPULSE_PASSWORD");
        if (username && password) {
          const res = await fetch("https://factpulse.fr/api/token/", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ username, password, client_uid: clientUid }),
          });
          if (res.ok) {
            const json = await res.json();
            const tok = json?.access_token || json?.token || json?.jwt || json?.access;
            if (tok) return tok;
          }
        }
      }
      return await getOrRefreshFactPulseToken(false);
    },
    defaultClientUid: Deno.env.get("FACTPULSE_CLIENT_UID") || null,
    allowProduction: Deno.env.get("FACTPULSE_ALLOW_PRODUCTION") || null,
    allowedCompanyIds: Deno.env.get("FACTPULSE_ALLOWED_COMPANY_IDS") || null,
    triggeredBy,
  });

  return new Response(JSON.stringify(summary), {
    status: summary.status === "error" ? 500 : 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
