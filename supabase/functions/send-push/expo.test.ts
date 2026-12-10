// Unit tests for push delivery. Run with: npm run test:push
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildMessages, channelFor, EXPO_PUSH_URL, safeEqual, sendToExpo, type ExpoMessage, type Notification } from './expo.ts';

const n: Notification = {
  id: 'n1',
  title: 'Ada can help',
  body: 'I can come this evening',
  url: '/post/p1',
  kind: 'response',
  conversation_id: 'c1',
};

test('builds one message per device with the deep link', () => {
  const msgs = buildMessages(n, ['tokA', 'tokB'], 3);
  assert.equal(msgs.length, 2);
  assert.deepEqual(msgs[0], {
    to: 'tokA',
    title: 'Ada can help',
    body: 'I can come this evening',
    data: { url: '/post/p1', notificationId: 'n1', kind: 'response', conversationId: 'c1' },
    sound: 'default',
    badge: 3,
    channelId: 'default',
    priority: 'high',
  });
});

test('chat messages use the messages channel and omit an empty body', () => {
  const [m] = buildMessages({ ...n, kind: 'message', body: null }, ['tok']);
  assert.equal(m.channelId, 'messages');
  assert.equal('body' in m, false);
  assert.equal('badge' in m, false);
});

function fakeFetch(responses: { ok: boolean; status: number; data?: unknown }[]) {
  const calls: { url: string; headers: Record<string, string>; body: ExpoMessage[] }[] = [];
  const impl = async (url: string, init: { headers: Record<string, string>; body: string }) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const r = responses[calls.length - 1];
    return { ok: r.ok, status: r.status, json: async () => ({ data: r.data }) };
  };
  return { impl, calls };
}

test('reports sent tickets and collects dead tokens', async () => {
  const msgs = buildMessages(n, ['good', 'gone', 'bad']);
  const { impl, calls } = fakeFetch([
    {
      ok: true,
      status: 200,
      data: [
        { status: 'ok', id: 't1' },
        { status: 'error', message: 'not registered', details: { error: 'DeviceNotRegistered' } },
        { status: 'error', message: 'too big', details: { error: 'MessageTooBig' } },
      ],
    },
  ]);
  const result = await sendToExpo(msgs, impl, 'secret-token');
  assert.equal(calls[0].url, EXPO_PUSH_URL);
  assert.equal(calls[0].headers.authorization, 'Bearer secret-token');
  assert.deepEqual(result, { sent: 1, failed: 2, deadTokens: ['gone'], errors: ['MessageTooBig'] });
});

test('splits more than 100 devices into batches', async () => {
  const tokens = Array.from({ length: 150 }, (_, i) => `t${i}`);
  const ok = (count: number) => ({ ok: true, status: 200, data: Array.from({ length: count }, (_, i) => ({ status: 'ok', id: `${i}` })) });
  const { impl, calls } = fakeFetch([ok(100), ok(50)]);
  const result = await sendToExpo(buildMessages(n, tokens), impl);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.length, 100);
  assert.equal(calls[1].body.length, 50);
  assert.equal(calls[0].headers.authorization, undefined);
  assert.equal(result.sent, 150);
});

test('an HTTP failure marks the whole batch failed', async () => {
  const { impl } = fakeFetch([{ ok: false, status: 503 }]);
  const result = await sendToExpo(buildMessages(n, ['a', 'b']), impl);
  assert.deepEqual(result, { sent: 0, failed: 2, deadTokens: [], errors: ['expo_http_503'] });
});

test('webhook secret comparison', () => {
  assert.equal(safeEqual('abc123', 'abc123'), true);
  assert.equal(safeEqual('abc123', 'abc124'), false);
  assert.equal(safeEqual('abc', 'abc123'), false);
});

test('trip check-ins use the safety channel', () => {
  assert.equal(channelFor('trip'), 'safety');
  assert.equal(channelFor('message'), 'messages');
  assert.equal(channelFor('reward'), 'default');
});
