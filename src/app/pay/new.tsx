// Buy airtime, data, TV, electricity or internet: for yourself, for a neebo, or a neebo's bill ask.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { Button, Card, Chip, Field, Loading, SafetyNote, Screen, T } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { fetchMyNeebos, type Neebo } from '@/lib/my-blocks';
import {
  type Customer,
  isPayService,
  localPhone,
  METER_TYPES,
  type MeterType,
  naira,
  payWithCheckout,
  type PayService,
  pointsDiscount,
  payTitle,
  hintLabel,
  SERVICES,
  useForeignPrice,
  usePlans,
  verifyCustomer,
} from '@/lib/pay';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors, fonts, radius, space } from '@/theme';

type Params = {
  service?: string;
  provider?: string;
  number?: string;
  account?: string;
  plan?: string;
  meterType?: string;
  amount?: string;
  billPost?: string;
};

type Bill = {
  post_id: string;
  service: PayService;
  provider: string;
  account_hint: string;
  plan_name: string | null;
  amount: number;
  paid_by_payment: string | null;
  author: { display_name: string | null } | null;
};

const QUICK = { airtime: [200, 500, 1000, 2000], electricity: [2000, 5000, 10000, 20000] } as Record<string, number[]>;

export default function NewPayment() {
  const params = useLocalSearchParams<Params>();
  if (params.billPost) return <PayBill postId={params.billPost} />;
  return <Order params={params} />;
}

function Order({ params }: { params: Params }) {
  const { session, profile } = useAuth();
  const userId = useUserId();
  const foreign = useForeignPrice(profile?.display_currency);
  const [service, setService] = useState<PayService>(isPayService(params.service) ? params.service : 'airtime');
  const info = SERVICES[service];
  const [provider, setProvider] = useState(params.provider ?? '');
  const [forWhom, setForWhom] = useState<'me' | 'neebo'>('me');
  const [neebos, setNeebos] = useState<Neebo[]>([]);
  const [forUser, setForUser] = useState<string | null>(null);
  const ownNumber = localPhone(session?.user.phone ?? '') ?? '';
  const [number, setNumber] = useState(params.number ?? ownNumber);
  const [account, setAccount] = useState(params.account ?? '');
  const [meterType, setMeterType] = useState<MeterType>((METER_TYPES as readonly string[]).includes(params.meterType ?? '') ? (params.meterType as MeterType) : 'prepaid');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [planCode, setPlanCode] = useState(params.plan ?? '');
  const [amountText, setAmountText] = useState(params.amount && !info.plans ? params.amount : '');
  const [usePoints, setUsePoints] = useState(false);
  const [busy, setBusy] = useState<'verify' | 'pay' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (forWhom === 'neebo' && neebos.length === 0) fetchMyNeebos(userId).then(setNeebos);
  }, [forWhom, neebos.length, userId]);

  // Plans for the chosen provider.
  const { plans, error: plansError } = usePlans(provider, info.plans);

  function pickService(s: PayService) {
    setService(s);
    setProvider('');
    setPlanCode('');
    setAccount('');
    setCustomer(null);
    setAmountText('');
    setError(null);
  }

  const plan = plans?.find((p) => p.code === planCode) ?? null;
  const amount = info.plans ? (plan?.amount ?? 0) : Number(amountText.replace(/[^\d]/g, '')) || 0;
  const discount = usePoints ? pointsDiscount(amount, profile?.points ?? 0) : 0;
  const pay = amount - discount;

  const problem = (() => {
    if (!provider) return 'Pick a provider.';
    if (!localPhone(number)) return 'Enter a Nigerian mobile number, e.g. 0803 123 4567.';
    if (forWhom === 'neebo' && !forUser) return 'Pick the neebo you’re paying for.';
    if (info.verify && !customer) return `Check the ${info.accountLabel?.toLowerCase()} first.`;
    if (info.accountLabel && !info.verify && account.trim().length < 4) return `Enter the ${info.accountLabel.toLowerCase()}.`;
    if (info.plans && !plan) return 'Pick a plan.';
    if (!info.plans && (amount < (info.min ?? 0) || amount > (info.max ?? Infinity)))
      return `Amount must be between ${naira(info.min ?? 0)} and ${naira(info.max ?? 0)}.`;
    return null;
  })();

  async function check() {
    setBusy('verify');
    setError(null);
    try {
      setCustomer(await verifyCustomer(service, provider, account, service === 'electricity' ? meterType : undefined));
    } catch (e) {
      setError(friendlyError(e));
    }
    setBusy(null);
  }

  async function submit() {
    if (problem) return setError(problem);
    setBusy('pay');
    setError(null);
    try {
      const { paymentId } = await payWithCheckout({
        service,
        provider,
        number,
        account: info.accountLabel ? account : undefined,
        meterType: service === 'electricity' ? meterType : undefined,
        planCode: info.plans ? planCode : undefined,
        amount: info.plans ? undefined : amount,
        usePoints,
        forUser: forWhom === 'neebo' ? forUser : null,
      });
      router.replace({ pathname: '/pay/[id]', params: { id: paymentId } });
    } catch (e) {
      setError(friendlyError(e));
    }
    setBusy(null);
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: `Buy ${info.label.toLowerCase()}` }} />
      <View style={styles.wrap}>
        {(Object.keys(SERVICES) as PayService[]).map((s) => (
          <Chip key={s} label={SERVICES[s].label} selected={service === s} onPress={() => pickService(s)} />
        ))}
      </View>

      <Section label="Provider">
        <View style={styles.wrap}>
          {info.providers.map((p) => (
            <Chip
              key={p.id}
              label={p.name}
              selected={provider === p.id}
              onPress={() => {
                setProvider(p.id);
                setCustomer(null);
                setPlanCode('');
              }}
            />
          ))}
        </View>
      </Section>

      <Section label="Who’s it for?">
        <View style={styles.wrap}>
          <Chip label="Me" selected={forWhom === 'me'} onPress={() => (setForWhom('me'), setForUser(null), setNumber(ownNumber))} />
          <Chip label="A neebo" selected={forWhom === 'neebo'} onPress={() => (setForWhom('neebo'), setNumber(''))} />
        </View>
        {forWhom === 'neebo' ? (
          neebos.length ? (
            <View style={styles.wrap}>
              {neebos.map((n) => (
                <Chip key={n.id} label={n.display_name ?? 'A neebo'} selected={forUser === n.id} onPress={() => setForUser(n.id)} />
              ))}
            </View>
          ) : (
            <T variant="label">Neebos from your Blocks show here. They’ll be told you paid, and see any token.</T>
          )
        ) : null}
      </Section>

      <Field
        label={service === 'airtime' || service === 'data' ? 'Phone number to top up' : 'Phone number for receipts'}
        value={number}
        onChangeText={setNumber}
        keyboardType="phone-pad"
        maxLength={16}
        placeholder="0803 123 4567"
        hint={forWhom === 'neebo' && (service === 'airtime' || service === 'data') ? 'Their number. It’s only used for this top-up.' : undefined}
      />

      {service === 'electricity' ? (
        <Section label="Meter type">
          <View style={styles.wrap}>
            {METER_TYPES.map((m) => (
              <Chip key={m} label={m === 'prepaid' ? 'Prepaid' : 'Postpaid'} selected={meterType === m} onPress={() => (setMeterType(m), setCustomer(null))} />
            ))}
          </View>
        </Section>
      ) : null}

      {info.accountLabel ? (
        <View style={{ gap: space.sm }}>
          <Field
            label={info.accountLabel}
            value={account}
            onChangeText={(v) => (setAccount(v), setCustomer(null))}
            keyboardType={service === 'internet' ? 'default' : 'number-pad'}
            maxLength={40}
          />
          {info.verify ? (
            customer ? (
              <Card tone="sage">
                <T variant="label" style={{ color: colors.navy }}>
                  Account name
                </T>
                <T variant="heading">{customer.name}</T>
                {customer.detail || customer.address ? <T variant="label">{[customer.detail, customer.address].filter(Boolean).join(' · ')}</T> : null}
              </Card>
            ) : (
              <Button title="Check account" variant="secondary" onPress={check} loading={busy === 'verify'} disabled={!provider || account.trim().length < 4} />
            )
          ) : null}
        </View>
      ) : null}

      {info.plans ? (
        <Section label="Plan">
          {!provider ? (
            <T variant="label">Pick a provider to see plans.</T>
          ) : plans === null ? (
            <Loading />
          ) : plans.length === 0 ? (
            <T variant="label">No plans available right now. Please try again later.</T>
          ) : (
            <View style={{ gap: space.xs }}>
              {plans.map((p) => (
                <Pressable
                  key={p.code}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: planCode === p.code }}
                  onPress={() => setPlanCode(p.code)}
                  style={[styles.plan, planCode === p.code && styles.planOn]}>
                  <T style={{ flex: 1, color: planCode === p.code ? colors.onPrimary : colors.text }}>{p.name}</T>
                  <T style={{ fontFamily: fonts.label, color: planCode === p.code ? colors.onPrimary : colors.text }}>{naira(p.amount)}</T>
                </Pressable>
              ))}
            </View>
          )}
        </Section>
      ) : (
        <View style={{ gap: space.sm }}>
          <Field
            label={`Amount (${naira(info.min ?? 0)} to ${naira(info.max ?? 0)})`}
            value={amountText}
            onChangeText={setAmountText}
            keyboardType="number-pad"
            maxLength={7}
            placeholder="₦"
          />
          <View style={styles.wrap}>
            {(QUICK[service] ?? []).map((q) => (
              <Chip key={q} label={naira(q)} selected={amount === q} onPress={() => setAmountText(String(q))} />
            ))}
          </View>
        </View>
      )}

      {profile && profile.points > 0 && amount > 0 ? (
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <T style={{ fontFamily: fonts.label }}>Use Neebo Points</T>
            <T variant="label">
              {pointsDiscount(amount, profile.points)} of your {profile.points} points for {naira(pointsDiscount(amount, profile.points))} off
            </T>
          </View>
          <Switch value={usePoints} onValueChange={setUsePoints} trackColor={{ true: colors.primary }} accessibilityLabel="Use Neebo Points" />
        </View>
      ) : null}

      {amount > 0 ? (
        <Card>
          <Line label={plan?.name ?? payTitle(service, provider)} value={naira(amount)} />
          {discount ? <Line label="Neebo Points" value={`−${naira(discount)}`} /> : null}
          <Line label="You pay" value={naira(pay)} strong />
          {foreign ? <T variant="label" style={{ textAlign: 'right' }}>{foreign(pay)}</T> : null}
        </Card>
      ) : null}

      {error || plansError ? <T style={{ color: colors.danger }}>{error ?? friendlyError(plansError)}</T> : null}
      <Button title={amount > 0 ? `Pay ${naira(pay)}` : 'Pay'} icon="lock-closed-outline" onPress={submit} loading={busy === 'pay'} disabled={busy !== null} />
      <SafetyNote>You’ll pay on Paystack’s secure page by card, bank transfer or USSD. If delivery fails, you get your money back automatically.</SafetyNote>
    </Screen>
  );
}

/** Paying the bill a neebo asked for. Their number and meter stay hidden; only the last 4 digits show. */
function PayBill({ postId }: { postId: string }) {
  const { profile } = useAuth();
  const foreign = useForeignPrice(profile?.display_currency);
  const [bill, setBill] = useState<Bill | null | undefined>(undefined);
  const [usePoints, setUsePoints] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from('bill_requests')
      .select('post_id, service, provider, account_hint, plan_name, amount, paid_by_payment, author:profiles!bill_requests_author_id_fkey(display_name)')
      .eq('post_id', postId)
      .maybeSingle()
      .then(({ data }) => setBill((data as Bill | null) ?? null));
  }, [postId]);

  if (bill === undefined) return <Loading />;
  if (!bill || bill.paid_by_payment)
    return (
      <Screen edges={[]}>
        <T variant="heading">{bill ? 'This bill has been paid' : 'Bill not available'}</T>
        <T style={{ color: colors.textMuted }}>Only the neebo who was chosen to help can pay a bill ask.</T>
      </Screen>
    );

  const name = bill.author?.display_name ?? 'your neebo';
  const discount = usePoints ? pointsDiscount(bill.amount, profile?.points ?? 0) : 0;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const { paymentId } = await payWithCheckout({
        service: bill!.service,
        provider: bill!.provider,
        number: '',
        usePoints,
        billPost: postId,
      });
      router.replace({ pathname: '/pay/[id]', params: { id: paymentId } });
    } catch (e) {
      setError(friendlyError(e));
    }
    setBusy(false);
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: `Pay for ${name}` }} />
      <Card tone="sage">
        <T variant="label" style={{ color: colors.navy }}>
          {name} asked for
        </T>
        <T variant="heading">
          {payTitle(bill.service, bill.provider)}
        </T>
        <T>{[bill.plan_name, hintLabel(bill.service, bill.account_hint)].filter(Boolean).join(' · ')}</T>
      </Card>
      {profile && profile.points > 0 ? (
        <View style={styles.switchRow}>
          <T style={{ flex: 1, fontFamily: fonts.label }}>Use Neebo Points ({naira(pointsDiscount(bill.amount, profile.points))} off)</T>
          <Switch value={usePoints} onValueChange={setUsePoints} trackColor={{ true: colors.primary }} accessibilityLabel="Use Neebo Points" />
        </View>
      ) : null}
      <Card>
        <Line label="Bill" value={naira(bill.amount)} />
        {discount ? <Line label="Neebo Points" value={`−${naira(discount)}`} /> : null}
        <Line label="You pay" value={naira(bill.amount - discount)} strong />
        {foreign ? <T variant="label" style={{ textAlign: 'right' }}>{foreign(bill.amount - discount)}</T> : null}
      </Card>
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title={`Pay ${naira(bill.amount - discount)} for ${name}`} icon="lock-closed-outline" onPress={submit} loading={busy} />
      <SafetyNote>The money goes straight to the provider, not to {name}. They’ll be told once it’s done.</SafetyNote>
    </Screen>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <T variant="label" style={{ color: colors.text }}>
        {label}
      </T>
      {children}
    </View>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <T style={[{ flex: 1 }, strong && { fontFamily: fonts.title }]}>{label}</T>
      <T style={strong ? { fontFamily: fonts.title } : undefined}>{value}</T>
    </View>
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
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
