// Delivery through the Expo push service (https://docs.expo.dev/push-notifications/sending-notifications/).
// No imports, so the same file runs in the Edge Function (Deno) and in the unit tests (Node).

export type Notification = {
  id: string;
  title: string;
  body: string | null;
  url: string;
  kind: string;
  conversation_id: string | null;
};

export type ExpoMessage = {
  to: string;
  title: string;
  body?: string;
  data: { url: string; notificationId: string; kind: string; conversationId: string | null };
  sound: 'default';
  badge?: number;
  channelId: string;
  priority: 'high';
};

export type ExpoTicket =
  | { status: 'ok'; id: string }
  | { status: 'error'; message: string; details?: { error?: string } };

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const MAX_PER_REQUEST = 100;

// Android channels, which match the ones the app creates (src/lib/push.ts).
export function channelFor(kind: string): string {
  if (kind === 'message') return 'messages';
  if (kind === 'trip') return 'safety';
  return 'default';
}

export function buildMessages(n: Notification, tokens: string[], badge?: number): ExpoMessage[] {
  return tokens.map((to) => ({
    to,
    title: n.title,
    ...(n.body ? { body: n.body } : {}),
    data: { url: n.url, notificationId: n.id, kind: n.kind, conversationId: n.conversation_id },
    sound: 'default',
    ...(badge !== undefined ? { badge } : {}),
    channelId: channelFor(n.kind),
    priority: 'high',
  }));
}

export type SendResult = {
  sent: number;
  failed: number;
  /** Tokens Expo says are no longer valid (app uninstalled, etc.). Delete them. */
  deadTokens: string[];
  errors: string[];
};

export function interpretTickets(messages: ExpoMessage[], tickets: ExpoTicket[]): SendResult {
  const result: SendResult = { sent: 0, failed: 0, deadTokens: [], errors: [] };
  tickets.forEach((ticket, i) => {
    if (ticket.status === 'ok') {
      result.sent += 1;
      return;
    }
    result.failed += 1;
    if (ticket.details?.error === 'DeviceNotRegistered') result.deadTokens.push(messages[i].to);
    else result.errors.push(ticket.details?.error ?? ticket.message);
  });
  return result;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

export async function sendToExpo(messages: ExpoMessage[], fetchImpl: FetchLike, accessToken?: string): Promise<SendResult> {
  const total: SendResult = { sent: 0, failed: 0, deadTokens: [], errors: [] };
  for (let i = 0; i < messages.length; i += MAX_PER_REQUEST) {
    const batch = messages.slice(i, i + MAX_PER_REQUEST);
    const res = await fetchImpl(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(batch),
    });
    if (!res.ok) {
      total.failed += batch.length;
      total.errors.push(`expo_http_${res.status}`);
      continue;
    }
    const { data } = (await res.json()) as { data: ExpoTicket[] };
    const r = interpretTickets(batch, data);
    total.sent += r.sent;
    total.failed += r.failed;
    total.deadTokens.push(...r.deadTokens);
    total.errors.push(...r.errors);
  }
  return total;
}

/** Constant-time string comparison for the webhook secret. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
