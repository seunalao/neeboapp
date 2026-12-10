// Builds the Paystack + VTpass gateways from the function's secrets.
import { Paystack } from './paystack.ts';
import type { Gateways } from './settle.ts';
import { Vtpass } from './vtpass.ts';

export function env(name: string, fallback?: string): string {
  const v = Deno.env.get(name) ?? fallback;
  if (v === undefined || v === '') throw new Error(`missing_secret_${name}`);
  return v;
}

export function vtpassClient(): Vtpass {
  return new Vtpass({
    baseUrl: env('VTPASS_BASE_URL', 'https://sandbox.vtpass.com/api'),
    apiKey: env('VTPASS_API_KEY'),
    publicKey: env('VTPASS_PUBLIC_KEY'),
    secretKey: env('VTPASS_SECRET_KEY'),
  });
}

export function paystackClient(): Paystack {
  return new Paystack(env('PAYSTACK_SECRET_KEY'));
}

export function gateways(): Gateways {
  const paystack = paystackClient();
  const vtpass = vtpassClient();
  return {
    verify: (ref) => paystack.verify(ref),
    refund: (ref) => paystack.refund(ref),
    vend: (r) => vtpass.vend(r),
    requery: (id) => vtpass.requery(id),
  };
}
