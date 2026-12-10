// paystack-webhook: Paystack tells us a charge succeeded. We never trust the payload's amount:
// settle() asks Paystack's API again, and the database makes delivery happen once.
//
// Deploy:  npx supabase functions deploy paystack-webhook --no-verify-jwt
// Then in the Paystack dashboard (Settings > API Keys & Webhooks) set the webhook URL to
//   https://<project-ref>.supabase.co/functions/v1/paystack-webhook
// Secrets: PAYSTACK_SECRET_KEY, VTPASS_* (see the pay function).
import { createClient } from 'npm:@supabase/supabase-js@2';

import { env, gateways } from '../_shared/gateways.ts';
import { validSignature } from '../_shared/paystack.ts';
import { settle } from '../_shared/settle.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get('x-paystack-signature'), env('PAYSTACK_SECRET_KEY')))) {
    return new Response('bad signature', { status: 401 });
  }
  const event = JSON.parse(raw) as { event?: string; data?: { reference?: string } };
  const reference = event.data?.reference ?? '';
  if (event.event !== 'charge.success' || !UUID.test(reference)) return new Response('ignored', { status: 200 });

  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  try {
    const status = await settle(admin, gateways(), reference);
    return new Response(status, { status: 200 });
  } catch (e) {
    // A 500 makes Paystack retry later; the sweep will also pick it up.
    console.error('settle failed', reference, e);
    return new Response('retry', { status: 500 });
  }
});
