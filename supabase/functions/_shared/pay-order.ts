// Turns what the app sends into an order we're willing to charge for. Prices for plans come from
// VTpass, never from the app, and accounts that need it are looked up before any money moves.
import { isPayService, localPhone, METER_TYPES, type MeterType, type PayService, SERVICES } from './pay-catalog.ts';
import type { Customer, Plan } from './vtpass.ts';

export type OrderInput = {
  service?: unknown;
  provider?: unknown;
  number?: unknown;
  account?: unknown;
  meterType?: unknown;
  planCode?: unknown;
  amount?: unknown;
};

export type Order = {
  service: PayService;
  provider: string;
  number: string;
  account: string | null;
  variationCode: string | null;
  planName: string | null;
  amount: number;
  customerName: string | null;
};

export class OrderError extends Error {}

export type Lookups = {
  plans(provider: string): Promise<Plan[]>;
  verify(provider: string, account: string, meterType?: MeterType): Promise<Customer | null>;
};

export async function buildOrder(input: OrderInput, lookups: Lookups): Promise<Order> {
  if (!isPayService(input.service)) throw new OrderError('invalid_service');
  const service = input.service;
  const info = SERVICES[service];
  const provider = String(input.provider ?? '');
  if (!info.providers.some((p) => p.id === provider)) throw new OrderError('invalid_provider');

  const number = localPhone(String(input.number ?? ''));
  if (!number) throw new OrderError('invalid_number');

  let account: string | null = null;
  if (info.accountLabel) {
    account = String(input.account ?? '').replace(/\s/g, '');
    if (!/^[0-9A-Za-z@._-]{4,40}$/.test(account)) throw new OrderError('invalid_account');
  }

  let meterType: MeterType | undefined;
  if (service === 'electricity') {
    meterType = METER_TYPES.find((m) => m === input.meterType);
    if (!meterType) throw new OrderError('invalid_meter_type');
  }

  let amount: number;
  let variationCode: string | null = null;
  let planName: string | null = null;
  if (info.plans) {
    const plans = await lookups.plans(provider);
    const plan = plans.find((p) => p.code === input.planCode);
    if (!plan) throw new OrderError('invalid_plan');
    variationCode = plan.code;
    planName = plan.name;
    amount = Math.ceil(plan.amount);
  } else {
    amount = Number(input.amount);
    if (!Number.isInteger(amount) || amount < (info.min ?? 50) || amount > (info.max ?? 500000)) {
      throw new OrderError('invalid_amount');
    }
    if (meterType) variationCode = meterType;
  }

  let customerName: string | null = null;
  if (info.verify) {
    const customer = await lookups.verify(provider, account!, meterType);
    if (!customer) throw new OrderError('customer_not_found');
    customerName = customer.name;
  }

  return { service, provider, number, account, variationCode, planName, amount, customerName };
}

/** Return URLs the app may ask Paystack to send people back to, e.g. "neebo://,https://neebo.app". */
export function allowedReturnUrl(url: unknown, allowedPrefixes: string): string | undefined {
  if (typeof url !== 'string') return undefined;
  const prefixes = allowedPrefixes.split(',').map((p) => p.trim()).filter(Boolean);
  return prefixes.some((p) => url.startsWith(p)) ? url : undefined;
}
