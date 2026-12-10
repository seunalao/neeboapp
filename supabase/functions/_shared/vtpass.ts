// VTpass client: plans, customer lookup, vending and requery.
// Docs: https://www.vtpass.com/documentation/ (sandbox: https://sandbox.vtpass.com/api).
// GET requests use the api-key + public-key headers; POST requests use api-key + secret-key.
import type { MeterType, PayService } from './pay-catalog.ts';

export type VtpassConfig = { baseUrl: string; apiKey: string; publicKey: string; secretKey: string };
type Fetch = typeof fetch;

export type Plan = { code: string; name: string; amount: number; fixed: boolean };
export type Customer = { name: string; address?: string; detail?: string; renewalAmount?: number };
export type VendOutcome = { outcome: 'delivered' | 'pending' | 'failed'; token: string | null; message: string | null };

/** VTpass wants request ids that start with the Lagos date and time (YYYYMMDDHHmm). */
export function requestId(now: Date = new Date(), random: () => number = Math.random): string {
  const lagos = new Date(now.getTime() + 60 * 60_000);
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${lagos.getUTCFullYear()}${p(lagos.getUTCMonth() + 1)}${p(lagos.getUTCDate())}${p(lagos.getUTCHours())}${p(lagos.getUTCMinutes())}`;
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let tail = '';
  for (let i = 0; i < 14; i++) tail += chars[Math.floor(random() * chars.length)];
  return stamp + tail;
}

// Response codes where VTpass did not (and will not) deliver, so a refund is safe.
// Anything else that isn't a clear success is treated as pending and requeried, never refunded blind.
const DEFINITE_FAILURES = new Set([
  '010', '011', '012', '013', '015', '016', '017', '018', '021', '022', '023', '024', '027', '028', '030', '034', '035',
]);

/** Turn a /pay or /requery response into delivered / pending / failed, plus any token. */
export function interpretVend(body: unknown): VendOutcome {
  const b = (body ?? {}) as Record<string, unknown>;
  const code = String(b.code ?? '');
  const content = (b.content ?? {}) as Record<string, unknown>;
  const tx = (content.transactions ?? {}) as Record<string, unknown>;
  const message = (b.response_description as string) ?? null;
  const token = extractToken(b);
  if (code === '000') {
    const status = String(tx.status ?? '').toLowerCase();
    if (status === 'delivered') return { outcome: 'delivered', token, message };
    if (status === 'failed' || status === 'reversed') return { outcome: 'failed', token: null, message };
    return { outcome: 'pending', token, message };
  }
  if (DEFINITE_FAILURES.has(code)) return { outcome: 'failed', token: null, message };
  return { outcome: 'pending', token: null, message };
}

function extractToken(b: Record<string, unknown>): string | null {
  const raw = (b.purchased_code ?? b.mainToken ?? b.token ?? b.Token) as string | undefined;
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/^\s*token\s*:?\s*/i, '').trim();
  return cleaned || null;
}

export function parsePlans(body: unknown): Plan[] {
  const content = ((body ?? {}) as { content?: Record<string, unknown> }).content ?? {};
  // VTpass has spelled this key both ways over the years.
  const list = (content.variations ?? content.varations ?? []) as Record<string, unknown>[];
  return list
    .map((v) => ({
      code: String(v.variation_code ?? ''),
      name: String(v.name ?? ''),
      amount: Number(v.variation_amount ?? 0),
      fixed: String(v.fixedPrice ?? 'Yes') === 'Yes',
    }))
    .filter((p) => p.code && p.amount > 0);
}

export function parseCustomer(body: unknown): Customer | null {
  const b = (body ?? {}) as { code?: string; content?: Record<string, unknown> };
  const c = b.content ?? {};
  if (b.code !== '000' || c.error || !c.Customer_Name) return null;
  const renewal = Number(c.Renewal_Amount ?? NaN);
  return {
    name: String(c.Customer_Name).trim(),
    address: c.Address ? String(c.Address).trim() : undefined,
    detail: c.Current_Bouquet ? String(c.Current_Bouquet) : c.Meter_Type ? String(c.Meter_Type) : undefined,
    renewalAmount: Number.isFinite(renewal) ? renewal : undefined,
  };
}

export type VendRequest = {
  requestId: string;
  service: PayService;
  provider: string;
  amount: number;
  phone: string;
  billersCode?: string | null;
  variationCode?: string | null;
};

/** The /pay body for each kind of service. */
export function vendBody(r: VendRequest): Record<string, unknown> {
  const base = { request_id: r.requestId, serviceID: r.provider, amount: r.amount, phone: r.phone };
  switch (r.service) {
    case 'airtime':
      return base;
    case 'data':
      return { ...base, billersCode: r.phone, variation_code: r.variationCode };
    case 'tv':
      return { ...base, billersCode: r.billersCode, variation_code: r.variationCode, subscription_type: 'change', quantity: 1 };
    case 'electricity':
      return { ...base, billersCode: r.billersCode, variation_code: r.variationCode };
    case 'internet':
      return { ...base, billersCode: r.billersCode, variation_code: r.variationCode, quantity: 1 };
  }
}

export class Vtpass {
  private cfg: VtpassConfig;
  private fetcher: Fetch;

  constructor(cfg: VtpassConfig, fetcher: Fetch = fetch) {
    this.cfg = cfg;
    this.fetcher = fetcher;
  }

  private async get(path: string) {
    const res = await this.fetcher(`${this.cfg.baseUrl}${path}`, {
      headers: { 'api-key': this.cfg.apiKey, 'public-key': this.cfg.publicKey },
    });
    return res.json();
  }

  private async post(path: string, body: unknown) {
    const res = await this.fetcher(`${this.cfg.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'api-key': this.cfg.apiKey, 'secret-key': this.cfg.secretKey, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.json();
  }

  async plans(provider: string): Promise<Plan[]> {
    return parsePlans(await this.get(`/service-variations?serviceID=${encodeURIComponent(provider)}`));
  }

  async verify(provider: string, billersCode: string, meterType?: MeterType): Promise<Customer | null> {
    const body: Record<string, string> = { serviceID: provider, billersCode };
    if (meterType) body.type = meterType;
    return parseCustomer(await this.post('/merchant-verify', body));
  }

  /** Never throws: a network error means we don't know, so it's pending and gets requeried. */
  async vend(r: VendRequest): Promise<VendOutcome & { raw: unknown }> {
    try {
      const raw = await this.post('/pay', vendBody(r));
      return { ...interpretVend(raw), raw };
    } catch (e) {
      return { outcome: 'pending', token: null, message: String(e), raw: null };
    }
  }

  async requery(requestId: string): Promise<VendOutcome & { raw: unknown }> {
    try {
      const raw = await this.post('/requery', { request_id: requestId });
      return { ...interpretVend(raw), raw };
    } catch (e) {
      return { outcome: 'pending', token: null, message: String(e), raw: null };
    }
  }
}
