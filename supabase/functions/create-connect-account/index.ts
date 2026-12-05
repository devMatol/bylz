import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { logEdgeFunctionError } from '../_shared/log-error.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
);
const stripeSecret = Deno.env.get('STRIPE_SECRET_KEY')!;
const stripe = new Stripe(stripeSecret, {
  appInfo: {
    name: 'Bylz Monetization',
    version: '1.0.0',
  },
});

function corsResponse(body: string | object | null, status = 200) {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': '*',
  };

  if (status === 204) {
    return new Response(null, { status, headers });
  }

  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
  });
}

Deno.serve(async (req) => {
  try {
    if (req.method === 'OPTIONS') {
      return corsResponse({}, 204);
    }

    if (req.method !== 'POST') {
      return corsResponse({ error: 'Method not allowed' }, 405);
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return corsResponse({ error: 'Authorization header required' }, 401);
    }
    const token = authHeader.replace('Bearer ', '');
    const {
      data: { user },
      error: getUserError,
    } = await supabase.auth.getUser(token);

    if (getUserError || !user) {
      return corsResponse({ error: 'Failed to authenticate user' }, 401);
    }

    // Lot 17 : Paiement par carte Stripe Connect réservé au plan Pro
    const { data: profile } = await supabase
      .from('profiles')
      .select('plan, is_admin')
      .eq('id', user.id)
      .maybeSingle();
    const userPlan = profile?.plan || 'starter';
    const isProAllowed = userPlan === 'pro' || userPlan === 'unlimited' || userPlan === 'admin' || profile?.is_admin === true;
    if (!isProAllowed || userPlan === 'starter' || userPlan === 'solo') {
      return corsResponse(
        { error: 'Le paiement en ligne par carte (Stripe Connect) est réservé à l’offre Pro (80 €/an).' },
        402
      );
    }

    const { data: companies, error: companyError } = await supabase
      .from('companies')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (companyError || !companies || companies.length === 0) {
      return corsResponse({ error: 'Entreprise introuvable' }, 200);
    }

    const company = companies.find((c: any) => c.legal_name && c.legal_name !== 'Mon Entreprise') || companies[0];

    let connectAccountId = company.stripe_connect_account_id;

    if (!connectAccountId) {
      const account = await stripe.accounts.create({
        type: 'express',
        country: 'FR',
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        business_type: 'individual',
        metadata: {
          user_id: user.id,
          company_id: company.id,
        },
      });

      connectAccountId = account.id;

      await supabase
        .from('companies')
        .update({ stripe_connect_account_id: connectAccountId })
        .eq('id', company.id);
    }

    const origin = req.headers.get('origin') || 'https://bylz.fr';
    let accountLink: Stripe.AccountLink;

    try {
      accountLink = await stripe.accountLinks.create({
        account: connectAccountId,
        refresh_url: `${origin}/settings`,
        return_url: `${origin}/settings`,
        type: 'account_onboarding',
      });
    } catch (linkErr: any) {
      console.warn(`Failed to create link for account ${connectAccountId}, creating fresh account:`, linkErr.message);
      
      const freshAccount = await stripe.accounts.create({
        type: 'express',
        country: 'FR',
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        business_type: 'individual',
        metadata: {
          user_id: user.id,
          company_id: company.id,
        },
      });

      connectAccountId = freshAccount.id;

      await supabase
        .from('companies')
        .update({ stripe_connect_account_id: connectAccountId })
        .eq('id', company.id);

      accountLink = await stripe.accountLinks.create({
        account: connectAccountId,
        refresh_url: `${origin}/settings`,
        return_url: `${origin}/settings`,
        type: 'account_onboarding',
      });
    }

    return corsResponse({ url: accountLink.url, accountId: connectAccountId });
  } catch (error: any) {
    console.error(`Create connect account error: ${error.message}`);
    await logEdgeFunctionError({ functionName: 'create-connect-account', err: error, req });
    let msg = error?.message || "Erreur lors de la création du compte Stripe Connect";
    if (msg.includes("signed up for Connect")) {
      msg = "Stripe Connect n'est pas encore activé sur votre compte Stripe. Rendez-vous sur https://dashboard.stripe.com/connect et cliquez sur 'Activer Connect' pour débloquer les comptes connectés.";
    } else if (msg.includes("managing losses") || msg.includes("platform-profile")) {
      msg = "Configuration Stripe requise : Rendez-vous sur https://dashboard.stripe.com/settings/connect/platform-profile et choisissez qui gère le risque (sélectionnez 'Stripe gère le risque').";
    }
    return corsResponse({ error: msg }, 200);
  }
});
