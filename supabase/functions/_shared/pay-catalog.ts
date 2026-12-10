// What Neebo Pay sells, shared by the app and the Edge Functions. No imports, so both can use it.
// Provider ids are VTpass serviceIDs. Check them against your VTpass dashboard before going live.

export type PayService = 'airtime' | 'data' | 'tv' | 'electricity' | 'internet';

export type Provider = { id: string; name: string };

export type ServiceInfo = {
  label: string;
  /** What the account number is called, when the service needs one besides a phone number. */
  accountLabel?: string;
  /** The customer must be looked up (name shown) before paying. */
  verify: boolean;
  /** Plans come from VTpass (data bundles, TV bouquets, internet plans). */
  plans: boolean;
  /** Free amount limits in naira, for services without plans. */
  min?: number;
  max?: number;
  providers: Provider[];
};

export const SERVICES: Record<PayService, ServiceInfo> = {
  airtime: {
    label: 'Airtime',
    verify: false,
    plans: false,
    min: 100,
    max: 50000,
    providers: [
      { id: 'mtn', name: 'MTN' },
      { id: 'airtel', name: 'Airtel' },
      { id: 'glo', name: 'Glo' },
      { id: 'etisalat', name: '9mobile' },
    ],
  },
  data: {
    label: 'Data',
    verify: false,
    plans: true,
    providers: [
      { id: 'mtn-data', name: 'MTN' },
      { id: 'airtel-data', name: 'Airtel' },
      { id: 'glo-data', name: 'Glo' },
      { id: 'etisalat-data', name: '9mobile' },
    ],
  },
  tv: {
    label: 'TV',
    accountLabel: 'Smartcard / IUC number',
    verify: true,
    plans: true,
    providers: [
      { id: 'dstv', name: 'DStv' },
      { id: 'gotv', name: 'GOtv' },
      { id: 'startimes', name: 'StarTimes' },
    ],
  },
  electricity: {
    label: 'Electricity',
    accountLabel: 'Meter number',
    verify: true,
    plans: false,
    min: 1000,
    max: 200000,
    providers: [
      { id: 'ikeja-electric', name: 'Ikeja Electric (IKEDC)' },
      { id: 'eko-electric', name: 'Eko Electric (EKEDC)' },
      { id: 'abuja-electric', name: 'Abuja (AEDC)' },
      { id: 'ibadan-electric', name: 'Ibadan (IBEDC)' },
      { id: 'enugu-electric', name: 'Enugu (EEDC)' },
      { id: 'portharcourt-electric', name: 'Port Harcourt (PHED)' },
      { id: 'kano-electric', name: 'Kano (KEDCO)' },
      { id: 'kaduna-electric', name: 'Kaduna (KAEDCO)' },
      { id: 'jos-electric', name: 'Jos (JED)' },
      { id: 'benin-electric', name: 'Benin (BEDC)' },
      { id: 'aba-electric', name: 'Aba Power' },
      { id: 'yola-electric', name: 'Yola (YEDC)' },
    ],
  },
  internet: {
    label: 'Internet',
    accountLabel: 'Account number',
    verify: false,
    plans: true,
    providers: [
      { id: 'spectranet', name: 'Spectranet' },
      { id: 'smile-direct', name: 'Smile' },
    ],
  },
};

export const METER_TYPES = ['prepaid', 'postpaid'] as const;
export type MeterType = (typeof METER_TYPES)[number];

/** Neebo Points: 1 point = ₦1 off, up to half the price and at most ₦500 per payment. */
export const POINTS_MAX_NAIRA = 500;
export function pointsDiscount(amount: number, points: number): number {
  return Math.max(0, Math.min(points, Math.floor(amount / 2), POINTS_MAX_NAIRA));
}

export function isPayService(s: unknown): s is PayService {
  return typeof s === 'string' && s in SERVICES;
}

export function providerName(service: PayService, id: string): string {
  return SERVICES[service].providers.find((p) => p.id === id)?.name ?? id;
}

/** Nigerian mobile numbers in the 11-digit local form VTpass expects (0803…). */
export function localPhone(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  if (/^0[789][01]\d{8}$/.test(digits)) return digits;
  if (/^234[789][01]\d{8}$/.test(digits)) return `0${digits.slice(3)}`;
  if (/^[789][01]\d{8}$/.test(digits)) return `0${digits}`;
  return null;
}

/** "₦1,500" */
export function naira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

/** "MTN data", "GOtv TV", "Eko Electric (EKEDC) electricity". */
export function payTitle(service: PayService, provider: string): string {
  return `${providerName(service, provider)} ${service === 'tv' ? 'TV' : SERVICES[service].label.toLowerCase()}`;
}

/** What the last 4 digits belong to: "meter ending 5678". */
export function hintLabel(service: PayService, hint: string): string {
  const thing = service === 'electricity' ? 'meter' : service === 'tv' ? 'smartcard' : service === 'internet' ? 'account' : 'number';
  return `${thing} ending ${hint}`;
}
