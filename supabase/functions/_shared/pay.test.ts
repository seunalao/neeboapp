import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';

import { localPhone, pointsDiscount } from './pay-catalog.ts';
import { allowedReturnUrl, buildOrder, type Lookups } from './pay-order.ts';
import { Paystack, validSignature } from './paystack.ts';
import { type Db, type Gateways, settle, sweep } from './settle.ts';
import { interpretVend, parseCustomer, parsePlans, requestId, vendBody } from './vtpass.ts';

// ---- catalog

test('nigerian numbers in any common form', () => {
  assert.equal(localPhone('0803 123 4567'), '08031234567');
  assert.equal(localPhone('+234 803 123 4567'), '08031234567');
  assert.equal(localPhone('8031234567'), '08031234567');
  assert.equal(localPhone('0603 123 4567'), null);
  assert.equal(localPhone('+44 7700 900123'), null);
});

test('points take at most half the price and at most ₦500', () => {
  assert.equal(pointsDiscount(1000, 300), 300);
  assert.equal(pointsDiscount(400, 2000), 200);
  assert.equal(pointsDiscount(20000, 2000), 500);
  assert.equal(pointsDiscount(1000, 0), 0);
});

// ---- VTpass

test('request ids start with the Lagos date and time', () => {
  const id = requestId(new Date('2026-12-10T23:30:00Z'), () => 0);
  assert.match(id, /^202612110030a{14}$/); // 00:30 the next day in Lagos
});

test('vend results: delivered, pending, failed', () => {
  assert.deepEqual(interpretVend({ code: '000', content: { transactions: { status: 'delivered' } }, purchased_code: 'Token : 1234-5678' }), {
    outcome: 'delivered',
    token: '1234-5678',
    message: null,
  });
  assert.equal(interpretVend({ code: '000', content: { transactions: { status: 'pending' } } }).outcome, 'pending');
  assert.equal(interpretVend({ code: '099', response_description: 'TRANSACTION IS PROCESSING' }).outcome, 'pending');
  assert.equal(interpretVend({ code: '016', response_description: 'TRANSACTION FAILED' }).outcome, 'failed');
  assert.equal(interpretVend({ code: '018', response_description: 'LOW WALLET BALANCE' }).outcome, 'failed');
  // Unknown codes and garbage are never treated as failures (that would refund something delivered).
  assert.equal(interpretVend({ code: '083' }).outcome, 'pending');
  assert.equal(interpretVend(null).outcome, 'pending');
});

test('plans parse either spelling of the variations key', () => {
  const plans = parsePlans({ content: { varations: [{ variation_code: 'mtn-1gb', name: '1GB 30 days', variation_amount: '1000.00', fixedPrice: 'Yes' }] } });
  assert.deepEqual(plans, [{ code: 'mtn-1gb', name: '1GB 30 days', amount: 1000, fixed: true }]);
  assert.equal(parsePlans({ content: { variations: [{ variation_code: '', name: 'x', variation_amount: '1' }] } }).length, 0);
});

test('customer lookup', () => {
  assert.equal(parseCustomer({ code: '000', content: { Customer_Name: ' ADA OBI ', Address: '12 Herbert Macaulay' } })?.name, 'ADA OBI');
  assert.equal(parseCustomer({ code: '000', content: { error: 'Invalid meter' } }), null);
});

test('vend bodies per service', () => {
  const base = { requestId: 'r', amount: 2000, phone: '08031234567' };
  assert.deepEqual(vendBody({ ...base, service: 'airtime', provider: 'mtn' }), { request_id: 'r', serviceID: 'mtn', amount: 2000, phone: '08031234567' });
  assert.equal(vendBody({ ...base, service: 'data', provider: 'mtn-data', variationCode: 'm1' }).billersCode, '08031234567');
  assert.equal(vendBody({ ...base, service: 'electricity', provider: 'ikeja-electric', billersCode: '450', variationCode: 'prepaid' }).variation_code, 'prepaid');
  assert.equal(vendBody({ ...base, service: 'tv', provider: 'dstv', billersCode: '703', variationCode: 'dstv-compact' }).subscription_type, 'change');
});

// ---- Paystack

test('webhook signatures', async () => {
  const body = '{"event":"charge.success"}';
  const sig = createHmac('sha512', 'sk_test_x').update(body).digest('hex');
  assert.equal(await validSignature(body, sig, 'sk_test_x'), true);
  assert.equal(await validSignature(body, sig, 'sk_test_y'), false);
  assert.equal(await validSignature(body + ' ', sig, 'sk_test_x'), false);
  assert.equal(await validSignature(body, null, 'sk_test_x'), false);
});

test('paystack initialize sends kobo and the reference', async () => {
  let sent: Record<string, unknown> = {};
  const fake = (async (_url: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ status: true, data: { authorization_url: 'https://checkout.paystack.com/abc' } }));
  }) as typeof fetch;
  const url = await new Paystack('sk', fake).initialize({ reference: 'pay-1', amountKobo: 470000, email: 'u@neebo.app' });
  assert.equal(url, 'https://checkout.paystack.com/abc');
  assert.equal(sent.amount, 470000);
  assert.equal(sent.reference, 'pay-1');
  assert.equal(sent.currency, 'NGN');
});

// ---- orders

const lookups: Lookups = {
  plans: async () => [{ code: 'mtn-1gb', name: '1GB 30 days', amount: 1000, fixed: true }],
  verify: async (_p, account) => (account === '45012345678' ? { name: 'ADA OBI' } : null),
};

test('plan prices come from VTpass, not the app', async () => {
  const order = await buildOrder({ service: 'data', provider: 'mtn-data', number: '0803 123 4567', planCode: 'mtn-1gb', amount: 1 }, lookups);
  assert.equal(order.amount, 1000);
  assert.equal(order.planName, '1GB 30 days');
  await assert.rejects(buildOrder({ service: 'data', provider: 'mtn-data', number: '08031234567', planCode: 'free' }, lookups), /invalid_plan/);
});

test('orders are checked before any money moves', async () => {
  await assert.rejects(buildOrder({ service: 'gold', provider: 'mtn' }, lookups), /invalid_service/);
  await assert.rejects(buildOrder({ service: 'airtime', provider: 'dstv', number: '08031234567', amount: 500 }, lookups), /invalid_provider/);
  await assert.rejects(buildOrder({ service: 'airtime', provider: 'mtn', number: '123', amount: 500 }, lookups), /invalid_number/);
  await assert.rejects(buildOrder({ service: 'airtime', provider: 'mtn', number: '08031234567', amount: 20 }, lookups), /invalid_amount/);
  await assert.rejects(buildOrder({ service: 'airtime', provider: 'mtn', number: '08031234567', amount: 99.5 }, lookups), /invalid_amount/);
  await assert.rejects(
    buildOrder({ service: 'electricity', provider: 'ikeja-electric', number: '08031234567', account: '45000000000', meterType: 'prepaid', amount: 5000 }, lookups),
    /customer_not_found/,
  );
  const ok = await buildOrder(
    { service: 'electricity', provider: 'ikeja-electric', number: '08031234567', account: '4501 2345 678', meterType: 'prepaid', amount: 5000 },
    lookups,
  );
  assert.equal(ok.customerName, 'ADA OBI');
  assert.equal(ok.variationCode, 'prepaid');
  assert.equal(ok.account, '45012345678');
});

test('return links must be on the allow list', () => {
  assert.equal(allowedReturnUrl('neebo://pay/done', 'neebo://'), 'neebo://pay/done');
  assert.equal(allowedReturnUrl('https://evil.example/steal', 'neebo://,https://neebo.app'), undefined);
});

// ---- settling

function fakeDb(answers: Record<string, unknown[]>) {
  const calls: string[] = [];
  const db: Db = {
    rpc(fn: string, args?: Record<string, unknown>) {
      calls.push(`${fn}${args?.p_outcome ? `:${args.p_outcome}` : ''}${args && 'p_ok' in args ? `:${args.p_ok}` : ''}`);
      const queue = answers[fn] ?? [];
      return Promise.resolve({ data: queue.length > 1 ? queue.shift() : queue[0], error: null });
    },
  };
  return { db, calls };
}

const payment = {
  id: 'p1', service: 'airtime' as const, provider: 'mtn', variation_code: null, recipient_number: '08031234567',
  billers_code: null, amount: 1000, vtpass_request_id: 'r1', status: 'vending',
};

function fakeGateways(over: Partial<Gateways> = {}): Gateways & { refunds: string[]; vends: number } {
  const g = {
    refunds: [] as string[],
    vends: 0,
    verify: async () => ({ paid: true, amountKobo: 100000, currency: 'NGN' }),
    refund: async (ref: string) => {
      g.refunds.push(ref);
    },
    vend: async () => {
      g.vends++;
      return { outcome: 'delivered' as const, token: null, message: null, raw: {} };
    },
    requery: async () => ({ outcome: 'delivered' as const, token: null, message: null, raw: {} }),
    ...over,
  };
  return g;
}

test('settle: paid once, delivered once', async () => {
  const { db, calls } = fakeDb({ pay_mark_paid: ['vend'], pay_get: [payment], pay_record_vend: ['delivered'] });
  const gw = fakeGateways();
  assert.equal(await settle(db, gw, 'p1'), 'delivered');
  assert.equal(gw.vends, 1);
  assert.deepEqual(calls, ['pay_mark_paid', 'pay_get', 'pay_record_vend:delivered']);
});

test('settle: a second caller does nothing', async () => {
  const { db } = fakeDb({ pay_mark_paid: ['noop'] });
  const gw = fakeGateways();
  assert.equal(await settle(db, gw, 'p1'), 'noop');
  assert.equal(gw.vends, 0);
});

test('settle: not paid yet means no delivery', async () => {
  const { db, calls } = fakeDb({});
  const gw = fakeGateways({ verify: async () => ({ paid: false, amountKobo: 0, currency: 'NGN' }) });
  assert.equal(await settle(db, gw, 'p1'), 'awaiting_payment');
  assert.deepEqual(calls, []);
});

test('settle: failed delivery is refunded; a failed refund is kept for retry', async () => {
  const failing = { vend: async () => ({ outcome: 'failed' as const, token: null, message: 'TRANSACTION FAILED', raw: {} }) };
  let { db } = fakeDb({ pay_mark_paid: ['vend'], pay_get: [payment], pay_record_vend: ['refund'], pay_record_refund: ['refunded'] });
  let gw = fakeGateways(failing);
  assert.equal(await settle(db, gw, 'p1'), 'refunded');
  assert.deepEqual(gw.refunds, ['p1']);

  ({ db } = fakeDb({ pay_mark_paid: ['vend'], pay_get: [payment], pay_record_vend: ['refund'], pay_record_refund: ['refund_pending'] }));
  gw = fakeGateways({ ...failing, refund: async () => Promise.reject(new Error('paystack down')) });
  assert.equal(await settle(db, gw, 'p1'), 'refund_pending');
});

test('sweep requeries pending deliveries and retries refunds', async () => {
  const { db, calls } = fakeDb({
    pay_expire_stale: [0],
    pay_pending_work: [[{ ...payment, status: 'pending_vend' }, { ...payment, id: 'p2', status: 'refund_pending' }]],
    pay_record_vend: ['delivered'],
    pay_record_refund: ['refunded'],
  });
  const gw = fakeGateways();
  assert.deepEqual(await sweep(db, gw), { p1: 'delivered', p2: 'refunded' });
  assert.deepEqual(gw.refunds, ['p2']);
  assert.ok(calls.includes('pay_record_vend:delivered'));
});
