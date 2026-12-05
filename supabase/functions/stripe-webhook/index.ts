import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { sendGa4Event } from '../_shared/ga4.ts';
import { logEdgeFunctionError } from '../_shared/log-error.ts';

const stripeSecret = Deno.env.get('STRIPE_SECRET_KEY')!;
const stripeWebhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET')!;
const stripe = new Stripe(stripeSecret, {
  appInfo: {
    name: 'Bylz Monetization',
    version: '1.0.0',
  },
});

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

const STRIPE_PRICE_SOLO = "price_1TvYmr2X0yCzQQsNrPbSS9NC";
const STRIPE_PRICE_PRO = "price_1TvYnW2X0yCzQQsN930PPkgJ";

Deno.serve(async (req) => {
  try {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204 });
    }

    if (req.method !== 'POST') {
      return new Response('Method not allowed', { status: 405 });
    }

    const body = await req.text();
    const signature = req.headers.get('stripe-signature');
    let event: Stripe.Event;

    // A payment notification is only trusted when Stripe signed it. Without a
    // valid signature anyone could post a fake "subscription paid" event.
    if (!stripeWebhookSecret) {
      console.error('STRIPE_WEBHOOK_SECRET is not configured; refusing webhook.');
      return new Response('Webhook not configured', { status: 500 });
    }

    if (!signature) {
      return new Response('Missing signature', { status: 400 });
    }

    try {
      event = await stripe.webhooks.constructEventAsync(body, signature, stripeWebhookSecret);
    } catch (error: any) {
      console.warn(`Webhook signature verification failed: ${error.message}`);
      return new Response('Invalid signature', { status: 400 });
    }

    // Idempotency check via stripe_webhook_events table (graceful if table missing)
    try {
      const { error: insertEventError } = await supabase
        .from('stripe_webhook_events')
        .insert({
          event_id: event.id,
          type: event.type,
          payload: event as any,
        });

      if (insertEventError && insertEventError.code === '23505') {
        console.log(`Event ${event.id} already processed`);
        return Response.json({ received: true, duplicate: true });
      }
    } catch (e: any) {
      console.warn('Notice recording webhook event:', e.message);
    }

    await handleWebhookEvent(event);

    return Response.json({ received: true });
  } catch (error: any) {
    console.error('Error processing webhook:', error);
    await logEdgeFunctionError({ functionName: 'stripe-webhook', source: 'stripe', severity: 'critical', err: error, req });
    return Response.json({ error: error.message }, { status: 500 });
  }
});

async function handleWebhookEvent(event: Stripe.Event) {
  console.log(`Processing event: ${event.type}`);

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      
      // Handle subscription checkout
      if (session.mode === 'subscription') {
        const customerId = session.customer as string;
        const subscriptionId = session.subscription as string;
        const userId = session.metadata?.user_id;

        let query = supabase.from('profiles').update({
          stripe_customer_id: customerId,
          stripe_subscription_id: subscriptionId,
          trial_used: true,
        });

        if (userId) {
          query = query.eq('id', userId);
        } else if (customerId) {
          query = query.eq('stripe_customer_id', customerId);
        }

        await query;

        const amountTotal = (session.amount_total ?? 0) / 100;
        const currency = (session.currency ?? 'eur').toUpperCase();
        await sendGa4Event({
          userId,
          userRefusedConsent: session.metadata?.cookie_consent === 'denied',
          event: {
            name: 'purchase',
            params: {
              transaction_id: session.id,
              value: amountTotal,
              currency,
              items: [
                {
                  item_id: session.metadata?.plan || 'subscription',
                  item_name: `Bylz Plan ${session.metadata?.plan || 'Subscription'}`,
                  price: amountTotal,
                  quantity: 1,
                },
              ],
            },
          },
        });
      }

      // Handle Connect Payment Link payment for invoice
      if (session.metadata?.invoice_id) {
        const invoiceId = session.metadata.invoice_id;
        const amountTotal = (session.amount_total ?? 0) / 100;

        // Check if invoice already paid or payment recorded
        const { data: invoice } = await supabase
          .from('invoices')
          .select('status, total_amount')
          .eq('id', invoiceId)
          .single();

        if (invoice && invoice.status !== 'paid') {
          const paidAt = new Date().toISOString();
          
          // Insert payment record
          await supabase.from('payments').insert({
            invoice_id: invoiceId,
            amount: amountTotal || invoice.total_amount,
            payment_method: 'stripe',
            payment_date: paidAt.split('T')[0],
            notes: 'Paiement en ligne Stripe Connect',
          });

          // Mark invoice as paid
          await supabase
            .from('invoices')
            .update({
              status: 'paid',
              paid_at: paidAt,
            })
            .eq('id', invoiceId);

          console.log(`Invoice ${invoiceId} marked as paid via Stripe Connect payment`);
        }
      }
      break;
    }

    case 'customer.subscription.updated': {
      const subscription = event.data.object as Stripe.Subscription;
      const customerId = subscription.customer as string;
      const priceId = subscription.items.data[0]?.price?.id;
      const status = subscription.status;

      let newPlan: 'starter' | 'solo' | 'pro' = 'starter';
      if (status === 'active' || status === 'trialing') {
        const metaPlan = subscription.metadata?.plan as 'starter' | 'solo' | 'pro' | undefined;
        if (metaPlan === 'pro' || metaPlan === 'solo') {
          newPlan = metaPlan;
        } else {
          const pLower = (priceId || '').toLowerCase();
          if (pLower.includes('pro') || priceId === STRIPE_PRICE_PRO || priceId === 'price_1TvYnW2X0yCzQQsN930PPkgJ') {
            newPlan = 'pro';
          } else if (pLower.includes('solo') || priceId === STRIPE_PRICE_SOLO || priceId === 'price_1TvYmr2X0yCzQQsNrPbSS9NC') {
            newPlan = 'solo';
          } else {
            // If price ID does not match string, check product name if available
            newPlan = 'pro'; // default active plan fallback
          }
        }
      }

      const trialEndsAt = subscription.trial_end
        ? new Date(subscription.trial_end * 1000).toISOString()
        : null;

      await supabase
        .from('profiles')
        .update({
          plan: newPlan,
          stripe_subscription_id: subscription.id,
          trial_ends_at: trialEndsAt,
        })
        .eq('stripe_customer_id', customerId);

      console.log(`Updated subscription for customer ${customerId}: plan = ${newPlan}`);
      break;
    }

    case 'customer.subscription.deleted': {
      const subscription = event.data.object as Stripe.Subscription;
      const customerId = subscription.customer as string;

      await supabase
        .from('profiles')
        .update({
          plan: 'starter',
          stripe_subscription_id: null,
          trial_ends_at: null,
        })
        .eq('stripe_customer_id', customerId);

      console.log(`Subscription deleted for customer ${customerId}: plan set to starter`);
      break;
    }

    case 'invoice.paid': {
      const invoice = event.data.object as Stripe.Invoice;
      const amountPaid = (invoice.amount_paid ?? 0) / 100;
      const currency = (invoice.currency ?? 'eur').toUpperCase();
      const customerId = invoice.customer as string;
      const subscriptionId = (typeof invoice.subscription === 'string' ? invoice.subscription : (invoice.subscription as any)?.id) as string | undefined;

      let userId = (invoice.metadata as any)?.user_id;
      if (!userId && customerId) {
        try {
          const { data: prof } = await supabase
            .from('profiles')
            .select('id')
            .eq('stripe_customer_id', customerId)
            .maybeSingle();
          userId = prof?.id;
        } catch {
          // ignore lookup error
        }
      }

      await sendGa4Event({
        userId,
        userRefusedConsent: (invoice.metadata as any)?.cookie_consent === 'denied',
        event: {
          name: 'purchase',
          params: {
            transaction_id: invoice.id,
            value: amountPaid,
            currency,
            items: [
              {
                item_id: subscriptionId || 'subscription_renewal',
                item_name: 'Bylz Abonnement',
                price: amountPaid,
                quantity: 1,
              },
            ],
          },
        },
      });
      break;
    }

    default:
      console.log(`Unhandled event type ${event.type}`);
  }
}