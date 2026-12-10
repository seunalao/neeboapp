// send-push: delivers one row of public.notifications to the recipient's devices.
//
// Called by the database (public.dispatch_push via pg_net) for every new notification.
// Deploy with:  npx supabase functions deploy send-push --no-verify-jwt
// Secrets:      PUSH_WEBHOOK_SECRET (must match the Vault secret push_webhook_secret)
//               EXPO_ACCESS_TOKEN   (optional; required if you turn on Expo "enhanced push security")
import { createClient } from 'npm:@supabase/supabase-js@2';

import { buildMessages, safeEqual, sendToExpo, type Notification } from './expo.ts';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  const expected = Deno.env.get('PUSH_WEBHOOK_SECRET') ?? '';
  const given = req.headers.get('x-webhook-secret') ?? '';
  if (!expected || !safeEqual(given, expected)) return json(401, { error: 'unauthorized' });

  const { notification_id } = (await req.json().catch(() => ({}))) as { notification_id?: string };
  if (!notification_id) return json(400, { error: 'notification_id required' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const { data: n, error } = await admin
    .from('notifications')
    .select('id, user_id, kind, title, body, url, conversation_id, pushed_at')
    .eq('id', notification_id)
    .maybeSingle();
  if (error) return json(500, { error: error.message });
  if (!n) return json(404, { error: 'not found' });
  if (n.pushed_at) return json(200, { skipped: 'already_pushed' });

  const finish = async (status: string) => {
    await admin.from('notifications').update({ pushed_at: new Date().toISOString(), push_status: status }).eq('id', n.id);
    return json(200, { status });
  };

  const { data: profile } = await admin.from('profiles').select('notify_push').eq('id', n.user_id).maybeSingle();
  if (!profile?.notify_push) return finish('push_off');

  const { data: tokens } = await admin.from('push_tokens').select('token').eq('user_id', n.user_id);
  if (!tokens?.length) return finish('no_device');

  // App icon badge: everything still unread.
  const { count } = await admin
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', n.user_id)
    .is('read_at', null);

  const messages = buildMessages(n as Notification, tokens.map((t) => t.token), count ?? undefined);
  const result = await sendToExpo(messages, fetch, Deno.env.get('EXPO_ACCESS_TOKEN') ?? undefined);

  if (result.deadTokens.length) {
    await admin.from('push_tokens').delete().in('token', result.deadTokens);
  }
  if (result.errors.length) console.error('push errors', n.id, result.errors);

  return finish(result.sent > 0 ? 'sent' : `failed:${result.errors[0] ?? 'device_not_registered'}`);
});
