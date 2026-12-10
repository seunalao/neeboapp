// Settling a payment: confirm the money with Paystack, deliver with VTpass, refund if delivery
// definitely failed. The database functions (pay_mark_paid etc.) make each step happen once,
// so the webhook, the app's "I'm back from checkout" check and the sweep can all call this safely.
import type { PayService } from './pay-catalog.ts';
import type { Verified } from './paystack.ts';
import type { VendOutcome, VendRequest } from './vtpass.ts';

export type Db = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export type PaymentRow = {
  id: string;
  service: PayService;
  provider: string;
  variation_code: string | null;
  recipient_number: string;
  billers_code: string | null;
  amount: number;
  vtpass_request_id: string;
  status: string;
};

export type Gateways = {
  verify(reference: string): Promise<Verified>;
  refund(reference: string): Promise<void>;
  vend(r: VendRequest): Promise<VendOutcome & { raw: unknown }>;
  requery(requestId: string): Promise<VendOutcome & { raw: unknown }>;
};

async function call<T>(db: Db, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

async function refund(db: Db, gw: Gateways, id: string): Promise<string> {
  try {
    await gw.refund(id);
    return await call<string>(db, 'pay_record_refund', { p_id: id, p_ok: true, p_error: null });
  } catch (e) {
    // Stays refund_pending; the sweep tries again and staff can see the error.
    await call(db, 'pay_record_refund', { p_id: id, p_ok: false, p_error: String(e) });
    return 'refund_pending';
  }
}

async function recordVend(db: Db, gw: Gateways, p: PaymentRow, v: VendOutcome & { raw: unknown }): Promise<string> {
  const next = await call<string>(db, 'pay_record_vend', {
    p_id: p.id,
    p_outcome: v.outcome,
    p_token: v.token,
    p_response: v.raw ?? null,
    p_error: v.outcome === 'delivered' ? null : v.message,
  });
  return next === 'refund' ? refund(db, gw, p.id) : next;
}

/** Check the money for one payment and take it as far as it can go. Returns the new status. */
export async function settle(db: Db, gw: Gateways, paymentId: string): Promise<string> {
  const verified = await gw.verify(paymentId);
  if (!verified.paid) return 'awaiting_payment';
  const next = await call<string>(db, 'pay_mark_paid', {
    p_id: paymentId,
    p_amount_kobo: verified.amountKobo,
    p_currency: verified.currency,
  });
  if (next === 'refund') return refund(db, gw, paymentId);
  if (next !== 'vend') return next; // already handled by another caller
  const p = await call<PaymentRow>(db, 'pay_get', { p_id: paymentId });
  const v = await gw.vend({
    requestId: p.vtpass_request_id,
    service: p.service,
    provider: p.provider,
    amount: p.amount,
    phone: p.recipient_number,
    billersCode: p.billers_code,
    variationCode: p.variation_code,
  });
  return recordVend(db, gw, p, v);
}

/** Finish anything left hanging: unconfirmed checkouts, pending deliveries, failed refunds. */
export async function sweep(db: Db, gw: Gateways): Promise<Record<string, string>> {
  await call(db, 'pay_expire_stale', {});
  const work = (await call<PaymentRow[]>(db, 'pay_pending_work', {})) ?? [];
  const results: Record<string, string> = {};
  for (const p of work) {
    try {
      if (p.status === 'awaiting_payment') results[p.id] = await settle(db, gw, p.id);
      else if (p.status === 'refund_pending') results[p.id] = await refund(db, gw, p.id);
      else results[p.id] = await recordVend(db, gw, p, await gw.requery(p.vtpass_request_id));
    } catch (e) {
      results[p.id] = `error: ${String(e)}`;
    }
  }
  return results;
}
