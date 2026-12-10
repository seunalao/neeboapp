// pay: everything the Pay tab needs from the server.
//
//   { action: 'plans', provider }                         -> { plans }        data bundles, bouquets
//   { action: 'verify', service, provider, account, meterType } -> { customer } name on the meter/card
//   { action: 'start', ...order, usePoints, forUser?, billPost?, returnUrl? } -> { paymentId, checkoutUrl }
//   { action: 'confirm', paymentId }                      -> { status }       after checkout closes
//   { action: 'sweep' } with x-sweep-secret               -> settles anything left hanging (pg_cron)
//
// Deploy:  npx supabase functions deploy pay --no-verify-jwt   (it checks the user's JWT itself,
//          so the sweep can call it with a secret instead)
// Secrets: PAYSTACK_SECRET_KEY, VTPASS_API_KEY, VTPASS_PUBLIC_KEY, VTPASS_SECRET_KEY,
//          VTPASS_BASE_URL (https://vtpass.com/api when live; sandbox by default),
//          PAY_SWEEP_SECRET, PAY_EMAIL_DOMAIN (Paystack needs an email; we send <user id>@this),
//          PAY_RETURN_URLS (allowed return links, default "neebo://")
import { createClient } from 'npm:@supabase/supabase-js@2';

import { env, gateways, paystackClient, vtpassClient } from '../_shared/gateways.ts';
import { isPayService, METER_TYPES, SERVICES } from '../_shared/pay-catalog.ts';
import { allowedReturnUrl, buildOrder, OrderError } from '../_shared/pay-order.ts';
import { safeEqual } from '../_shared/paystack.ts';
import { settle, sweep } from '../_shared/settle.ts';
import { requestId, type Plan } from '../_shared/vtpass.ts';

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...cors } });

// Plans change rarely; keep them for 10 minutes per function instance.
const planCache = new Map<string, { at: number; plans: Plan[] }>();
async function plansFor(provider: string): Promise<Plan[]> {
  const hit = planCache.get(provider);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.plans;
  const plans = await vtpassClient().plans(provider);
  planCache.set(provider, { at: Date.now(), plans });
  return plans;
}

const lookups = {
  plans: plansFor,
  verify: (provider: string, account: string, meterType?: (typeof METER_TYPES)[number]) =>
    vtpassClient().verify(provider, account, meterType),
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  if (body.action === 'sweep') {
    const secret = Deno.env.get('PAY_SWEEP_SECRET') ?? '';
    if (!secret || !safeEqual(req.headers.get('x-sweep-secret') ?? '', secret)) return json(401, { error: 'unauthorized' });
    return json(200, await sweep(admin, gateways()));
  }

  // Everything else is for a signed-in person.
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: auth } = await admin.auth.getUser(jwt);
  const user = auth?.user;
  if (!user) return json(401, { error: 'unauthorized' });

  try {
    switch (body.action) {
      case 'plans': {
        const provider = String(body.provider ?? '');
        const known = Object.values(SERVICES).some((s) => s.plans && s.providers.some((p) => p.id === provider));
        if (!known) return json(400, { error: 'invalid_provider' });
        return json(200, { plans: await plansFor(provider) });
      }

      case 'verify': {
        if (!isPayService(body.service) || !SERVICES[body.service].verify) return json(400, { error: 'invalid_service' });
        const meterType = METER_TYPES.find((m) => m === body.meterType);
        const customer = await lookups.verify(String(body.provider ?? ''), String(body.account ?? '').replace(/\s/g, ''), meterType);
        return customer ? json(200, { customer }) : json(400, { error: 'customer_not_found' });
      }

      case 'start': {
        let input: Record<string, unknown> = body;
        const billPost = typeof body.billPost === 'string' ? body.billPost : null;
        if (billPost) {
          // Paying someone's bill ask: their details, read here because the helper can't see them.
          const { data: bill } = await admin.from('bill_requests').select('*').eq('post_id', billPost).maybeSingle();
          if (!bill) return json(400, { error: 'not_your_bill' });
          input = {
            service: bill.service,
            provider: bill.provider,
            number: bill.recipient_number,
            account: bill.billers_code,
            meterType: bill.meter_type,
            planCode: bill.variation_code,
            amount: bill.amount,
          };
        }
        const order = await buildOrder(input, lookups);
        // A plan's price can change after someone asks; don't charge a helper more than they agreed.
        if (billPost && order.amount !== input.amount) return json(400, { error: 'price_changed' });

        const { data: payment, error } = await admin.rpc('pay_create', {
          p_user: user.id,
          p_service: order.service,
          p_provider: order.provider,
          p_number: order.number,
          p_amount: order.amount,
          p_request_id: requestId(),
          p_variation_code: order.variationCode,
          p_plan_name: order.planName,
          p_billers_code: order.account,
          p_customer_name: order.customerName,
          p_use_points: body.usePoints === true,
          p_for_user: typeof body.forUser === 'string' ? body.forUser : null,
          p_bill_post: billPost,
        });
        if (error) return json(400, { error: error.message });

        try {
          const checkoutUrl = await paystackClient().initialize({
            reference: payment.id,
            amountKobo: payment.charge_amount * 100,
            email: `${user.id}@${env('PAY_EMAIL_DOMAIN', 'neebo.app')}`,
            callbackUrl: allowedReturnUrl(body.returnUrl, Deno.env.get('PAY_RETURN_URLS') ?? 'neebo://'),
            metadata: { service: order.service, provider: order.provider, cancel_action: allowedReturnUrl(body.returnUrl, Deno.env.get('PAY_RETURN_URLS') ?? 'neebo://') },
          });
          return json(200, { paymentId: payment.id, checkoutUrl });
        } catch (e) {
          await admin.rpc('pay_cancel', { p_id: payment.id, p_error: String(e) });
          console.error('paystack initialize failed', e);
          return json(502, { error: 'checkout_unavailable' });
        }
      }

      case 'confirm': {
        const id = String(body.paymentId ?? '');
        const { data: p } = await admin.from('payments').select('id, user_id, status').eq('id', id).maybeSingle();
        if (!p || p.user_id !== user.id) return json(404, { error: 'payment_not_found' });
        if (p.status !== 'awaiting_payment') return json(200, { status: p.status });
        return json(200, { status: await settle(admin, gateways(), id) });
      }

      default:
        return json(400, { error: 'unknown_action' });
    }
  } catch (e) {
    if (e instanceof OrderError) return json(400, { error: e.message });
    console.error('pay error', body.action, e);
    return json(500, { error: 'pay_unavailable' });
  }
});
