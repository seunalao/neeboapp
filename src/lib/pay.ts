import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';

import type { MeterType, PayService } from '../../supabase/functions/_shared/pay-catalog';
import { supabase } from './supabase';

export * from '../../supabase/functions/_shared/pay-catalog';

export type PayStatus = 'awaiting_payment' | 'vending' | 'pending_vend' | 'delivered' | 'refund_pending' | 'refunded' | 'expired';

export type Payment = {
  id: string;
  user_id: string;
  service: PayService;
  provider: string;
  variation_code: string | null;
  plan_name: string | null;
  account_hint: string;
  customer_name: string | null;
  amount: number;
  points_used: number;
  charge_amount: number;
  for_user_id: string | null;
  bill_post_id: string | null;
  status: PayStatus;
  token: string | null;
  error: string | null;
  created_at: string;
  completed_at: string | null;
};

export const PAYMENT_COLUMNS =
  'id, user_id, service, provider, variation_code, plan_name, account_hint, customer_name, amount, points_used, charge_amount, for_user_id, bill_post_id, status, token, error, created_at, completed_at';

export type Plan = { code: string; name: string; amount: number; fixed: boolean };
export type Customer = { name: string; address?: string; detail?: string; renewalAmount?: number };

export type OrderRequest = {
  service: PayService;
  provider: string;
  number: string;
  account?: string;
  meterType?: MeterType;
  planCode?: string;
  amount?: number;
  usePoints: boolean;
  forUser?: string | null;
  billPost?: string | null;
};

/** Call the pay Edge Function. Errors come back as their code (e.g. "customer_not_found"). */
async function invokePay<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('pay', { body });
  if (error) {
    const context = (error as { context?: Response }).context;
    const parsed = context ? await context.json().catch(() => null) : null;
    throw new Error((parsed as { error?: string } | null)?.error ?? error.message);
  }
  return data as T;
}

export const fetchPlans = (provider: string) => invokePay<{ plans: Plan[] }>({ action: 'plans', provider }).then((r) => r.plans);

/** Plans for a provider: null while loading, [] when none, plus an error code if the lookup failed. */
export function usePlans(provider: string, enabled: boolean): { plans: Plan[] | null; error: unknown } {
  const [result, setResult] = useState<{ provider: string; plans: Plan[]; error: unknown } | null>(null);
  useEffect(() => {
    if (!enabled || !provider) return;
    let cancelled = false;
    fetchPlans(provider)
      .then((plans) => !cancelled && setResult({ provider, plans, error: null }))
      .catch((error) => !cancelled && setResult({ provider, plans: [], error }));
    return () => {
      cancelled = true;
    };
  }, [provider, enabled]);
  return result?.provider === provider ? result : { plans: null, error: null };
}

export const verifyCustomer = (service: PayService, provider: string, account: string, meterType?: MeterType) =>
  invokePay<{ customer: Customer }>({ action: 'verify', service, provider, account, meterType }).then((r) => r.customer);

export const confirmPayment = (paymentId: string) => invokePay<{ status: PayStatus }>({ action: 'confirm', paymentId }).then((r) => r.status);

/**
 * Create the payment, open Paystack checkout, and check the result when the person comes back.
 * Delivery also happens without the app (Paystack's webhook), so closing early is safe.
 */
export async function payWithCheckout(order: OrderRequest): Promise<{ paymentId: string; status: PayStatus }> {
  const returnUrl = Linking.createURL('/pay/return');
  const { paymentId, checkoutUrl } = await invokePay<{ paymentId: string; checkoutUrl: string }>({ action: 'start', ...order, returnUrl });
  await WebBrowser.openAuthSessionAsync(checkoutUrl, returnUrl);
  const status = await confirmPayment(paymentId).catch(() => 'awaiting_payment' as const);
  return { paymentId, status };
}

/** One payment, kept up to date as it moves from paid to delivered. */
export function usePayment(id: string) {
  const [payment, setPayment] = useState<Payment | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      supabase
        .from('payments')
        .select(PAYMENT_COLUMNS)
        .eq('id', id)
        .maybeSingle()
        .then(({ data }) => {
          if (!cancelled) setPayment((data as Payment | null) ?? null);
        });
    load();
    const channel = supabase
      .channel(`payment:${id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'payments', filter: `id=eq.${id}` }, load)
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [id]);
  return payment;
}

export const STATUS_TEXT: Record<PayStatus, { label: string; done: boolean }> = {
  awaiting_payment: { label: 'Waiting for payment', done: false },
  vending: { label: 'Paid, delivering…', done: false },
  pending_vend: { label: 'Paid, still delivering', done: false },
  delivered: { label: 'Done', done: true },
  refund_pending: { label: 'Refund in progress', done: false },
  refunded: { label: 'Refunded', done: true },
  expired: { label: 'Not paid', done: true },
};

// ---- Prices in your own currency (diaspora)

export const CURRENCIES = [
  { code: 'GBP', symbol: '£' },
  { code: 'USD', symbol: '$' },
  { code: 'EUR', symbol: '€' },
  { code: 'CAD', symbol: 'C$' },
] as const;

/** A formatter for "≈ £2.10", or null when there's no currency set or no recent rate. */
export function useForeignPrice(currency: string | null | undefined): ((naira: number) => string) | null {
  const [rate, setRate] = useState<number | null>(null);
  useEffect(() => {
    if (!currency) return;
    let cancelled = false;
    supabase
      .from('fx_rates')
      .select('ngn_per_unit, updated_at')
      .eq('currency', currency)
      .maybeSingle()
      .then(({ data }) => {
        const r = data as { ngn_per_unit: number; updated_at: string } | null;
        // Old rates would mislead; show nothing rather than a stale price.
        const fresh = r && Date.now() - new Date(r.updated_at).getTime() < 7 * 86400_000;
        if (!cancelled) setRate(fresh ? Number(r.ngn_per_unit) : null);
      });
    return () => {
      cancelled = true;
    };
  }, [currency]);
  if (!currency || !rate) return null;
  const symbol = CURRENCIES.find((c) => c.code === currency)?.symbol ?? '';
  return (naira: number) => `≈ ${symbol}${(naira / rate).toFixed(2)}`;
}
