// One payment: live status, the electricity token, and what happens if delivery fails.
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Loading, SafetyNote, Screen, T, Tag } from '@/components/ui';
import { useUserId } from '@/lib/auth';
import { confirmPayment, naira, payTitle, STATUS_TEXT, usePayment, type Payment } from '@/lib/pay';
import { shareText } from '@/lib/share';
import { friendlyError } from '@/lib/supabase';
import { colors, fonts, space } from '@/theme';

const EXPLAIN: Partial<Record<Payment['status'], string>> = {
  awaiting_payment: 'We haven’t heard from Paystack yet. If you paid, this updates by itself within a few minutes.',
  vending: 'Your payment came through. We’re delivering it now.',
  pending_vend:
    'Your payment came through, but the provider is slow to confirm. We keep checking. Don’t pay again: if it doesn’t go through, you get your money back.',
  refund_pending: 'Delivery didn’t go through, so we’re sending your money back to how you paid. Banks can take a few working days.',
  refunded: 'Delivery didn’t go through, so your money was sent back to how you paid. Any points you used are back too.',
  expired: 'This payment wasn’t completed, so nothing was charged. Any points you used are back.',
};

export default function PaymentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useUserId();
  const payment = usePayment(id);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (payment === undefined) return <Loading />;
  if (!payment)
    return (
      <Screen edges={[]}>
        <T variant="heading">Payment not found</T>
      </Screen>
    );

  const p = payment;
  const status = STATUS_TEXT[p.status];
  const mine = p.user_id === userId;
  const what = payTitle(p.service, p.provider);
  const tone = p.status === 'delivered' ? 'sage' : p.status === 'refund_pending' || p.status === 'refunded' ? 'apricot' : 'navy';

  async function check() {
    setChecking(true);
    setError(null);
    try {
      await confirmPayment(p.id);
    } catch (e) {
      setError(friendlyError(e));
    }
    setChecking(false);
  }

  async function copy() {
    await Clipboard.setStringAsync(p.token ?? '');
    setCopied(true);
  }

  return (
    <Screen edges={[]}>
      <View style={styles.head}>
        <View style={[styles.icon, p.status === 'delivered' && { backgroundColor: colors.primary }]}>
          <Ionicons
            name={p.status === 'delivered' ? 'checkmark' : status.done ? 'receipt-outline' : 'time-outline'}
            size={30}
            color={p.status === 'delivered' ? colors.onPrimary : colors.navy}
          />
        </View>
        <T variant="title" style={{ textAlign: 'center' }}>
          {naira(p.amount)} {what}
        </T>
        <View style={{ alignSelf: 'center' }}>
          <Tag label={status.label} tone={tone} />
        </View>
      </View>

      {p.token ? (
        <Card tone="sage">
          <T variant="label" style={{ color: colors.navy }}>
            Your token
          </T>
          <T selectable style={styles.token}>
            {p.token}
          </T>
          <View style={styles.row}>
            <Button title={copied ? 'Copied' : 'Copy'} icon="copy-outline" variant="secondary" onPress={copy} style={{ flex: 1 }} />
            <Button
              title="Send"
              icon="share-outline"
              variant="secondary"
              onPress={() => shareText(`${what} token: ${p.token}`)}
              style={{ flex: 1 }}
            />
          </View>
        </Card>
      ) : null}

      {EXPLAIN[p.status] ? <T style={{ color: colors.textMuted }}>{EXPLAIN[p.status]}</T> : null}

      <Card>
        {p.plan_name ? <Line label="Plan" value={p.plan_name} /> : null}
        {p.customer_name ? <Line label="Account name" value={p.customer_name} /> : null}
        <Line label={p.service === 'electricity' ? 'Meter' : p.service === 'tv' ? 'Smartcard' : 'Number'} value={`ending ${p.account_hint}`} />
        {mine ? (
          <>
            <Line label="Amount" value={naira(p.amount)} />
            {p.points_used ? <Line label="Neebo Points" value={`−${naira(p.points_used)}`} /> : null}
            <Line label="You paid" value={naira(p.charge_amount)} strong />
          </>
        ) : (
          <Line label="Paid for you" value="By a neebo" />
        )}
        <Line label="Reference" value={p.id.slice(0, 8).toUpperCase()} />
        <Line label="Date" value={new Date(p.created_at).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })} />
      </Card>

      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      {mine && p.status === 'awaiting_payment' ? (
        <Button title="I’ve paid, check again" icon="refresh-outline" variant="secondary" onPress={check} loading={checking} />
      ) : null}
      {p.bill_post_id ? (
        <Button title="Back to the ask" variant="quiet" onPress={() => router.push({ pathname: '/post/[id]', params: { id: p.bill_post_id! } })} />
      ) : null}
      {mine ? (
        <Button
          title="Something wrong? Talk to us"
          icon="help-circle-outline"
          variant="quiet"
          onPress={() => router.push({ pathname: '/support', params: { about: `Payment ${p.id.slice(0, 8).toUpperCase()}` } })}
        />
      ) : null}
      <SafetyNote>Neebo will never ask for your card PIN or OTP in chat. Only enter them on Paystack’s page.</SafetyNote>
    </Screen>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <T style={[{ color: colors.textMuted }, strong && { color: colors.text, fontFamily: fonts.title }]}>{label}</T>
      <T style={[{ flex: 1, textAlign: 'right' }, strong && { fontFamily: fonts.title }]}>{value}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sage,
  },
  token: { fontFamily: fonts.title, fontSize: 24, letterSpacing: 1, color: colors.navy, paddingVertical: space.sm },
  row: { flexDirection: 'row', gap: space.sm },
  line: { flexDirection: 'row', gap: space.md, paddingVertical: 2 },
});
