import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { APRICOT_TINT } from '@/components/daily';

import { Button, Card, Screen, T, Tag } from '@/components/ui';
import type { IconName } from '@/components/ui';
import { BUILD_LABEL } from '@/lib/build';
import { formatPhone } from '@/lib/phone';
import { useMyEmail } from '@/lib/private-details';
import { useAuth, useUserId } from '@/lib/auth';
import { BADGE_GOALS, BADGES, useTrustBadges } from '@/lib/badges';
import { timeAgo } from '@/lib/location';
import { streakStatus } from '@/lib/neebo-time';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, space } from '@/theme';

type LedgerRow = { id: string; amount: number; note: string | null; created_at: string };

export default function Me() {
  const { profile, session, signOut, refreshProfile } = useAuth();
  const email = useMyEmail();
  const userId = useUserId();
  const [stats, setStats] = useState({ asks: 0, gives: 0, helped: 0 });
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [isPro, setIsPro] = useState(false);
  const myBadges = useTrustBadges([userId])[userId] ?? [];

  useFocusEffect(
    useCallback(() => {
      refreshProfile();
      (async () => {
        const { data } = await supabase
          .from('points_ledger')
          .select('id, amount, note, created_at')
          .order('created_at', { ascending: false })
          .limit(10);
        setLedger((data as LedgerRow[]) ?? []);
        const { count: proCount } = await supabase.from('pro_profiles').select('user_id', { count: 'exact', head: true }).eq('user_id', userId);
        setIsPro((proCount ?? 0) > 0);
        const [asks, gives, helped] = await Promise.all([
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', userId).eq('kind', 'ask'),
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', userId).eq('kind', 'give'),
          supabase.from('responses').select('id', { count: 'exact', head: true }).eq('responder_id', userId).eq('status', 'chosen'),
        ]);
        setStats({ asks: asks.count ?? 0, gives: gives.count ?? 0, helped: helped.count ?? 0 });
      })();
    }, [userId, refreshProfile]),
  );

  if (!profile) return null;
  const streak = streakStatus(profile);

  return (
    <Screen>
      <T variant="title">{profile.display_name}</T>

      <Card>
        <View style={styles.detailsHead}>
          <T variant="heading">Your details</T>
          <Button title="Edit" icon="create-outline" variant="quiet" onPress={() => router.push('/edit-profile')} style={styles.editButton} />
        </View>
        <Detail icon="call-outline" label="Phone" value={formatPhone(session?.user.phone) ?? 'Not set'} />
        <Detail
          icon="mail-outline"
          label="Email"
          value={email === undefined ? '…' : (email ?? 'Not added yet')}
          muted={!email}
        />
        <Detail icon="location-outline" label="Area" value={profile.area_name ?? 'Not set'} />
        {profile.roles.length || profile.trades.length ? (
          <View style={{ gap: space.xs }}>
            <T variant="label">Who you are</T>
            <View style={styles.tags}>
              {profile.roles.map((r) => (
                <Tag key={r} label={r} />
              ))}
              {profile.trades.map((t) => (
                <Tag key={t} label={t} tone="apricot" />
              ))}
            </View>
          </View>
        ) : null}
        {profile.interests.length ? (
          <View style={{ gap: space.xs }}>
            <T variant="label">Into</T>
            <View style={styles.tags}>
              {profile.interests.map((i) => (
                <Tag key={i} label={i} />
              ))}
            </View>
          </View>
        ) : null}
        <T variant="label">Your phone number and email are only shown to you.</T>
      </Card>


      <View style={styles.stats}>
        <View style={[styles.highlight, { backgroundColor: APRICOT_TINT }]}>
          <Ionicons name={streak.days > 0 ? 'flame' : 'flame-outline'} size={24} color={colors.navy} />
          <T variant="title">{streak.days}</T>
          <T variant="label" style={{ color: colors.navy, textAlign: 'center' }}>
            Day streak{'\n'}(best {Math.max(profile.longest_streak, streak.days)})
          </T>
        </View>
        <View style={[styles.highlight, { backgroundColor: colors.sage }]}>
          <Ionicons name="star" size={24} color={colors.navy} />
          <T variant="title">{profile.points}</T>
          <T variant="label" style={{ color: colors.navy, textAlign: 'center' }}>
            Neebo Points
          </T>
        </View>
      </View>

      {streak.days > 0 ? (
        <Button title="Share my streak" icon="share-social-outline" variant="secondary" onPress={() => router.push({ pathname: '/share', params: { type: 'streak' } })} />
      ) : null}

      <Card>
        <T variant="heading">Your trust badges</T>
        <T variant="label">Neighbours see these on your posts and responses. They come from what you do, so nobody can set them.</T>
        {BADGE_GOALS.map((key) => {
          const earned = myBadges.includes(key);
          return (
            <View key={key} style={styles.badgeRow}>
              <Ionicons name={earned ? BADGES[key].icon : 'ellipse-outline'} size={20} color={colors.navy} />
              <View style={{ flex: 1 }}>
                <T style={{ fontFamily: fonts.label }}>{BADGES[key].label}</T>
                <T variant="label">{earned ? 'Earned' : key === 'id_checked' ? 'Coming soon: an ID check with the Neebo team.' : BADGES[key].how}</T>
              </View>
            </View>
          );
        })}
      </Card>

      <Card>
        <T variant="heading">How to earn points</T>
        <T>• Help someone with their ask and get chosen: +20</T>
        <T>• Pass on a free item: +20</T>
        <T>• Keep your streak going: +5 at 3 days, +15 at 7, +30 at 14, +75 at 30</T>
        <T variant="label">Your streak grows each day you ask, give or help. In Pay, each point is ₦1 off, up to ₦500 a payment.</T>
      </Card>

      {ledger.length > 0 ? (
        <Card>
          <T variant="heading">Recent points</T>
          {ledger.map((l) => (
            <View key={l.id} style={styles.ledgerRow}>
              <View style={{ flex: 1 }}>
                <T numberOfLines={2}>{l.note ?? 'Neebo Points'}</T>
                <T variant="label">{timeAgo(l.created_at)}</T>
              </View>
              <T variant="heading" style={{ fontSize: 17 }}>
                {l.amount > 0 ? '+' : ''}
                {l.amount}
              </T>
            </View>
          ))}
        </Card>
      ) : null}

      <View style={styles.stats}>
        <Stat value={stats.asks} label="Asks" />
        <Stat value={stats.gives} label="Gives" />
        <Stat value={stats.helped} label="Times you neebed" />
      </View>

      {isPro ? (
        <Button title="View my pro page" icon="construct-outline" variant="secondary" onPress={() => router.push({ pathname: '/pro/[id]', params: { id: userId } })} />
      ) : (
        <Card>
          <T variant="heading">Do you offer a service?</T>
          <T style={{ color: colors.textMuted }}>Artisans, technicians and professionals can set up a pro profile so neighbours can find, message and rate them.</T>
          <Button title="Set up a pro profile" icon="construct-outline" variant="secondary" onPress={() => router.push('/pro-edit')} />
        </Card>
      )}

      <Card tone="sage">
        <T variant="heading">Neebo house rules</T>
        <T>• Chat in the app. Your number stays hidden.</T>
        <T>• Neebos only see your rough area, never your address.</T>
        <T>• Never pay before you see it.</T>
        <T>• Asks are never for cash. Asking for cash on a free item gets you banned.</T>
        <T>• Meet in public places and tell someone you trust where you’re going.</T>
      </Card>

      <Button title="Settings" icon="settings-outline" variant="secondary" onPress={() => router.push('/settings')} />
      <Button title="Sign out" variant="quiet" onPress={signOut} />
      <T variant="label" style={{ textAlign: 'center' }}>
        Neebo {BUILD_LABEL}
      </T>
    </Screen>
  );
}

function Detail({ icon, label, value, muted }: { icon: IconName; label: string; value: string; muted?: boolean }) {
  return (
    <View style={styles.detail}>
      <Ionicons name={icon} size={20} color={colors.navy} />
      <View style={{ flex: 1 }}>
        <T variant="label">{label}</T>
        <T style={muted ? { color: colors.textMuted } : undefined}>{value}</T>
      </View>
    </View>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <Card style={{ flex: 1, alignItems: 'center' }}>
      <T variant="title">{value}</T>
      <T variant="label" style={{ textAlign: 'center' }}>
        {label}
      </T>
    </Card>
  );
}

const styles = StyleSheet.create({
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 4 },
  stats: { flexDirection: 'row', gap: space.sm },
  highlight: { flex: 1, alignItems: 'center', gap: 2, padding: space.lg, borderRadius: radius.lg },
  ledgerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  detailsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  editButton: { minHeight: 36, paddingHorizontal: space.sm },
  detail: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});

