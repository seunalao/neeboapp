// The Pay tab: airtime, data, TV, electricity and internet, for you or a neebo.
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { APRICOT_TINT } from '@/components/daily';
import { Button, Card, type IconName, SafetyNote, Screen, T, Tag } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { naira, PAYMENT_COLUMNS, type Payment, type PayService, POINTS_MAX_NAIRA, payTitle, SERVICES, STATUS_TEXT } from '@/lib/pay';
import { timeAgo } from '@/lib/location';
import { supabase } from '@/lib/supabase';
import { colors, radius, space } from '@/theme';

const TILES: { service: PayService; icon: IconName }[] = [
  { service: 'airtime', icon: 'call-outline' },
  { service: 'data', icon: 'cellular-outline' },
  { service: 'tv', icon: 'tv-outline' },
  { service: 'electricity', icon: 'flash-outline' },
  { service: 'internet', icon: 'wifi-outline' },
];

type Recent = {
  service: PayService;
  provider: string;
  recipient_number: string;
  billers_code: string | null;
  variation_code: string | null;
  plan_name: string | null;
  customer_name: string | null;
  amount: number;
};

export default function PayTab() {
  const { profile } = useAuth();
  const userId = useUserId();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [recent, setRecent] = useState<Recent[]>([]);

  useFocusEffect(
    useCallback(() => {
      supabase
        .from('payments')
        .select(PAYMENT_COLUMNS)
        .or(`user_id.eq.${userId},for_user_id.eq.${userId}`)
        .neq('status', 'expired')
        .order('created_at', { ascending: false })
        .limit(15)
        .then(({ data }) => setPayments((data as Payment[]) ?? []));
      supabase.rpc('pay_recent_numbers').then(({ data }) => setRecent(((data as Recent[]) ?? []).slice(0, 4)));
    }, [userId]),
  );

  function buyAgain(r: Recent) {
    router.push({
      pathname: '/pay/new',
      params: {
        service: r.service,
        provider: r.provider,
        number: r.recipient_number,
        account: r.billers_code ?? '',
        plan: r.service === 'electricity' ? '' : (r.variation_code ?? ''),
        meterType: r.service === 'electricity' ? (r.variation_code ?? '') : '',
        amount: String(r.amount),
      },
    });
  }

  return (
    <Screen>
      <T variant="title">Pay</T>
      <T style={{ color: colors.textMuted }}>Bills and top-ups for you, or for a neebo who needs a hand.</T>

      <View style={styles.grid}>
        {TILES.map((t) => (
          <Pressable
            key={t.service}
            accessibilityRole="button"
            accessibilityLabel={`Buy ${SERVICES[t.service].label}`}
            onPress={() => router.push({ pathname: '/pay/new', params: { service: t.service } })}
            style={({ pressed }) => [styles.tile, pressed && { opacity: 0.8 }]}>
            <Ionicons name={t.icon} size={26} color={colors.navy} />
            <T style={styles.tileLabel}>{SERVICES[t.service].label}</T>
          </Pressable>
        ))}
      </View>

      {profile && profile.points > 0 ? (
        <Card style={{ backgroundColor: APRICOT_TINT, borderColor: APRICOT_TINT }}>
          <View style={styles.row}>
            <Ionicons name="star" size={22} color={colors.navy} />
            <View style={{ flex: 1 }}>
              <T variant="heading">{profile.points} Neebo Points</T>
              <T variant="label" style={{ color: colors.navy }}>
                Use them for up to {naira(POINTS_MAX_NAIRA)} off any payment (at most half the price).
              </T>
            </View>
          </View>
        </Card>
      ) : null}

      <Card tone="sage">
        <T variant="heading">Pay for them</T>
        <T>Pick “A neebo” when you pay, or help with a neebo’s “bill paid” ask. Need help yourself? Ask your neebos.</T>
        <Button
          title="Ask a neebo to pay a bill"
          icon="hand-left-outline"
          variant="secondary"
          onPress={() => router.push({ pathname: '/compose', params: { kind: 'ask', category: 'bill' } })}
        />
      </Card>

      {recent.length ? (
        <View style={{ gap: space.sm }}>
          <T variant="heading">Buy again</T>
          {recent.map((r) => (
            <Card key={`${r.service}${r.provider}${r.recipient_number}${r.billers_code}`} onPress={() => buyAgain(r)}>
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <T style={{ fontWeight: '600' }}>
                    {payTitle(r.service, r.provider)}
                  </T>
                  <T variant="label">
                    {[r.customer_name, r.plan_name, `ending ${(r.billers_code ?? r.recipient_number).slice(-4)}`].filter(Boolean).join(' · ')}
                  </T>
                </View>
                <T variant="label" style={{ color: colors.text }}>
                  {naira(r.amount)}
                </T>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      <View style={{ gap: space.sm }}>
        <T variant="heading">Recent</T>
        {payments.length === 0 ? (
          <T style={{ color: colors.textMuted }}>Your payments will show here.</T>
        ) : (
          payments.map((p) => (
            <Card key={p.id} onPress={() => router.push({ pathname: '/pay/[id]', params: { id: p.id } })}>
              <View style={styles.row}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T style={{ fontWeight: '600' }}>
                    {payTitle(p.service, p.provider)}
                    {p.for_user_id === userId ? ' (paid for you)' : p.for_user_id ? ' for a neebo' : ''}
                  </T>
                  <T variant="label">
                    {naira(p.amount)} · {timeAgo(p.created_at)}
                  </T>
                </View>
                <Tag
                  label={STATUS_TEXT[p.status].label}
                  tone={p.status === 'delivered' ? 'navy' : p.status === 'refund_pending' || p.status === 'pending_vend' ? 'apricot' : 'sage'}
                />
              </View>
            </Card>
          ))
        )}
      </View>

      <SafetyNote>Neebo never asks for your card PIN or OTP in a chat. Pay only through this tab, never by sending cash to a stranger.</SafetyNote>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    width: '31.5%',
    flexGrow: 1,
    aspectRatio: 1.25,
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
  },
  tileLabel: { fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
