// Paystack client: start a checkout, verify a payment, refund, and check webhook signatures.
// Docs: https://paystack.com/docs/api/
type Fetch = typeof fetch;

const API = 'https://api.paystack.co';

export type Verified = { paid: boolean; amountKobo: number; currency: string };

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Paystack signs each webhook with HMAC-SHA512 of the raw body, keyed with your secret key. */
export async function validSignature(rawBody: string, signature: string | null, secretKey: string): Promise<boolean> {
  if (!signature || !secretKey) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secretKey), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return safeEqual(hex, signature.toLowerCase());
}

export class Paystack {
  private secretKey: string;
  private fetcher: Fetch;

  constructor(secretKey: string, fetcher: Fetch = fetch) {
    this.secretKey = secretKey;
    this.fetcher = fetcher;
  }

  private async call(path: string, init: RequestInit = {}) {
    const res = await this.fetcher(`${API}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${this.secretKey}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
    });
    const body = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: Record<string, unknown> };
    if (!res.ok || !body.status) throw new Error(body.message ?? `paystack_http_${res.status}`);
    return body.data ?? {};
  }

  /** Returns the checkout page to open. Amounts are in kobo. */
  async initialize(p: { reference: string; amountKobo: number; email: string; callbackUrl?: string; metadata?: unknown }): Promise<string> {
    const data = await this.call('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({
        reference: p.reference,
        amount: p.amountKobo,
        email: p.email,
        currency: 'NGN',
        callback_url: p.callbackUrl,
        metadata: p.metadata,
        channels: ['card', 'bank', 'ussd', 'bank_transfer'],
      }),
    });
    return String(data.authorization_url);
  }

  async verify(reference: string): Promise<Verified> {
    const data = await this.call(`/transaction/verify/${encodeURIComponent(reference)}`);
    return { paid: data.status === 'success', amountKobo: Number(data.amount ?? 0), currency: String(data.currency ?? '') };
  }

  async refund(reference: string): Promise<void> {
    await this.call('/refund', { method: 'POST', body: JSON.stringify({ transaction: reference }) });
  }
}
