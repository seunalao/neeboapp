// Bill details on a "A bill paid" ask, so the neebo who helps can pay it straight from Pay.
// The number and meter/smartcard are stored privately: the helper only ever sees the last 4 digits.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Card, Chip, Field, Loading, T, Tag } from '@/components/ui';
import { localPhone, METER_TYPES, type MeterType, naira, type PayService, type Plan, payTitle, hintLabel, SERVICES, usePlans, verifyCustomer } from '@/lib/pay';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors, fonts, radius, space } from '@/theme';

export type BillDraft = {
  service: PayService;
  provider: string;
  number: string;
  account: string;
  meterType: MeterType;
  plan: Plan | null;
  amountText: string;
  customerName: string | null;
};

export const emptyBill = (number = ''): BillDraft => ({
  service: 'electricity',
  provider: '',
  number,
  account: '',
  meterType: 'prepaid',
  plan: null,
  amountText: '',
  customerName: null,
});

export function billAmount(b: BillDraft): number {
  return SERVICES[b.service].plans ? (b.plan?.amount ?? 0) : Number(b.amountText.replace(/[^\d]/g, '')) || 0;
}

export function billProblem(b: BillDraft): string | null {
  const info = SERVICES[b.service];
  if (!b.provider) return 'Pick the bill’s provider.';
  if (!localPhone(b.number)) return 'Enter a Nigerian mobile number for the bill.';
  if (info.verify && !b.customerName) return `Check the ${info.accountLabel?.toLowerCase()} first.`;
  if (info.accountLabel && b.account.replace(/\s/g, '').length < 4) return `Enter the ${info.accountLabel.toLowerCase()}.`;
  if (info.plans && !b.plan) return 'Pick a plan for the bill.';
  const amount = billAmount(b);
  if (!info.plans && (amount < (info.min ?? 0) || amount > (info.max ?? Infinity)))
    return `The bill must be between ${naira(info.min ?? 0)} and ${naira(info.max ?? 0)}.`;
  return null;
}

/** The bill_requests row for a post. */
export function billRow(postId: string, b: BillDraft) {
  const info = SERVICES[b.service];
  return {
    post_id: postId,
    service: b.service,
    provider: b.provider,
    recipient_number: localPhone(b.number),
    billers_code: info.accountLabel ? b.account.replace(/\s/g, '') : null,
    meter_type: b.service === 'electricity' ? b.meterType : null,
    variation_code: b.plan?.code ?? null,
    plan_name: b.plan?.name ?? null,
    amount: billAmount(b),
  };
}

export function BillForm({ value, onChange }: { value: BillDraft; onChange: (b: BillDraft) => void }) {
  const b = value;
  const info = SERVICES[b.service];
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<BillDraft>) => onChange({ ...b, ...patch });

  const { plans, error: plansError } = usePlans(b.provider, info.plans);

  async function check() {
    setChecking(true);
    setError(null);
    try {
      const c = await verifyCustomer(b.service, b.provider, b.account, b.service === 'electricity' ? b.meterType : undefined);
      set({ customerName: c.name });
    } catch (e) {
      setError(friendlyError(e));
    }
    setChecking(false);
  }

  return (
    <Card>
      <T variant="heading" style={{ fontSize: 17 }}>
        Bill details (optional)
      </T>
      <T variant="label">Add them and the neebo you choose can pay it in Pay. They only see the last 4 digits of your number or meter.</T>

      <View style={styles.wrap}>
        {(Object.keys(SERVICES) as PayService[]).map((s) => (
          <Chip
            key={s}
            label={SERVICES[s].label}
            selected={b.service === s}
            onPress={() => onChange({ ...emptyBill(b.number), service: s })}
          />
        ))}
      </View>
      <View style={styles.wrap}>
        {info.providers.map((p) => (
          <Chip key={p.id} label={p.name} selected={b.provider === p.id} onPress={() => set({ provider: p.id, plan: null, customerName: null })} />
        ))}
      </View>

      <Field label="Phone number" value={b.number} onChangeText={(number) => set({ number })} keyboardType="phone-pad" maxLength={16} placeholder="0803 123 4567" />

      {b.service === 'electricity' ? (
        <View style={styles.wrap}>
          {METER_TYPES.map((m) => (
            <Chip key={m} label={m === 'prepaid' ? 'Prepaid' : 'Postpaid'} selected={b.meterType === m} onPress={() => set({ meterType: m, customerName: null })} />
          ))}
        </View>
      ) : null}

      {info.accountLabel ? (
        <Field
          label={info.accountLabel}
          value={b.account}
          onChangeText={(account) => set({ account, customerName: null })}
          keyboardType={b.service === 'internet' ? 'default' : 'number-pad'}
          maxLength={40}
        />
      ) : null}
      {info.verify ? (
        b.customerName ? (
          <T>
            Account name: <T style={{ fontFamily: fonts.label }}>{b.customerName}</T>
          </T>
        ) : (
          <Button title="Check account" variant="secondary" onPress={check} loading={checking} disabled={!b.provider || b.account.trim().length < 4} />
        )
      ) : null}

      {info.plans ? (
        !b.provider ? null : plans === null ? (
          <Loading />
        ) : (
          <View style={{ gap: space.xs }}>
            {plans.map((p) => {
              const on = b.plan?.code === p.code;
              return (
                <Pressable
                  key={p.code}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => set({ plan: p })}
                  style={[styles.plan, on && styles.planOn]}>
                  <T style={{ flex: 1, color: on ? colors.onPrimary : colors.text }}>{p.name}</T>
                  <T style={{ fontFamily: fonts.label, color: on ? colors.onPrimary : colors.text }}>{naira(p.amount)}</T>
                </Pressable>
              );
            })}
          </View>
        )
      ) : (
        <Field
          label={`Amount (${naira(info.min ?? 0)} to ${naira(info.max ?? 0)})`}
          value={b.amountText}
          onChangeText={(amountText) => set({ amountText })}
          keyboardType="number-pad"
          maxLength={7}
          placeholder="₦"
        />
      )}
      {error || plansError ? <T style={{ color: colors.danger }}>{error ?? friendlyError(plansError)}</T> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  planOn: { backgroundColor: colors.primary, borderColor: colors.primary },
});

type BillSummary = {
  service: PayService;
  provider: string;
  account_hint: string;
  plan_name: string | null;
  amount: number;
  paid_by_payment: string | null;
};

/** The bill on an ask, for its author and the neebo they chose. Others see nothing (RLS returns no row). */
export function BillCard({ postId, canPay, authorName }: { postId: string; canPay: boolean; authorName: string }) {
  const [bill, setBill] = useState<BillSummary | null>(null);
  useEffect(() => {
    supabase
      .from('bill_requests')
      .select('service, provider, account_hint, plan_name, amount, paid_by_payment')
      .eq('post_id', postId)
      .maybeSingle()
      .then(({ data }) => setBill((data as BillSummary | null) ?? null));
  }, [postId]);
  if (!bill) return null;
  const paid = !!bill.paid_by_payment;
  return (
    <Card tone="sage">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <T variant="heading" style={{ flex: 1, fontSize: 17 }}>
          {payTitle(bill.service, bill.provider)} · {naira(bill.amount)}
        </T>
        {paid ? <Tag icon="checkmark-circle-outline" label="Paid" tone="navy" /> : null}
      </View>
      <T variant="label" style={{ color: colors.navy }}>
        {[bill.plan_name, hintLabel(bill.service, bill.account_hint)].filter(Boolean).join(' · ')}
      </T>
      {paid && bill.paid_by_payment ? (
        <Button
          title="See receipt"
          variant="secondary"
          icon="receipt-outline"
          onPress={() => router.push({ pathname: '/pay/[id]', params: { id: bill.paid_by_payment! } })}
        />
      ) : canPay ? (
        <Button
          title={`Pay ${naira(bill.amount)} for ${authorName}`}
          icon="wallet-outline"
          onPress={() => router.push({ pathname: '/pay/new', params: { billPost: postId } })}
        />
      ) : (
        <T variant="label">The neebo you choose can pay this straight to the provider in Pay.</T>
      )}
    </Card>
  );
}
