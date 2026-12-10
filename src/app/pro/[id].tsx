// A pro's public page: what they do, their work, and what neighbours who used them said.
import { Image } from 'expo-image';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { TrustBadges } from '@/components/badges';
import { AssociationTag, Stars } from '@/components/pro';
import { Button, Card, Empty, Loading, SafetyNote, Screen, T, Tag } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { useTrustBadges } from '@/lib/badges';
import { describeDistance, distanceKm, timeAgo } from '@/lib/location';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors, radius, space } from '@/theme';

type ProPage = {
  user_id: string;
  business_name: string | null;
  trade: string;
  bio: string | null;
  services: string | null;
  association: string | null;
  association_confirmed: boolean;
  work_photos: string[];
  available: boolean;
  rating_avg: number | null;
  rating_count: number;
  jobs_done: number;
  profiles: { display_name: string | null; area_name: string | null; approx_lat: number | null; approx_lng: number | null; current_streak: number } | null;
};

type Review = {
  id: string;
  rating: number;
  comment: string | null;
  created_at: string;
  reviewer: { display_name: string | null } | null;
};

export default function ProProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useUserId();
  const { profile } = useAuth();
  const [pro, setPro] = useState<ProPage | null | undefined>(undefined);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = id === userId;
  const badges = useTrustBadges([id]);

  const load = useCallback(async () => {
    const [{ data }, { data: revs }] = await Promise.all([
      supabase
        .from('pro_profiles')
        .select('*, profiles(display_name, area_name, approx_lat, approx_lng, current_streak)')
        .eq('user_id', id)
        .maybeSingle(),
      supabase
        .from('reviews')
        .select('id, rating, comment, created_at, reviewer:profiles!reviews_reviewer_id_fkey(display_name)')
        .eq('pro_id', id)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);
    setPro((data as ProPage | null) ?? null);
    setReviews((revs as Review[] | null) ?? []);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function message() {
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('start_chat', { other_user: id });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else router.push({ pathname: '/chat/[id]', params: { id: data as string } });
  }

  if (pro === undefined) return <Loading />;
  if (pro === null)
    return (
      <Screen edges={[]}>
        <Empty icon="construct-outline" title="No pro profile" body="This neebo hasn’t set up a pro profile." />
      </Screen>
    );

  const name = pro.profiles?.display_name ?? 'A neebo';
  const km = pro.profiles
    ? distanceKm(
        { lat: profile?.approx_lat ?? null, lng: profile?.approx_lng ?? null },
        { lat: pro.profiles.approx_lat, lng: pro.profiles.approx_lng },
      )
    : null;

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: pro.business_name || name }} />
      <View style={{ gap: space.sm }}>
        <T variant="title">{pro.business_name || name}</T>
        <T style={{ color: colors.textMuted }}>
          {[pro.trade, pro.business_name ? name : null, describeDistance(mine ? null : km, pro.profiles?.area_name ?? null)].filter(Boolean).join(' · ')}
        </T>
        <Stars rating={pro.rating_avg} count={pro.rating_count} size={18} />
        <View style={styles.tags}>
          {pro.jobs_done > 0 ? <Tag icon="checkmark-done-outline" label={`${pro.jobs_done} ${pro.jobs_done === 1 ? 'job' : 'jobs'} through Neebo`} /> : null}
          {!pro.available ? <Tag icon="moon-outline" label="Not taking jobs right now" tone="apricot" /> : null}
          <AssociationTag name={pro.association} confirmed={pro.association_confirmed} />
        </View>
        <TrustBadges badges={badges[pro.user_id]?.filter((b) => b !== 'association')} max={4} />
      </View>

      {mine ? (
        <Button title="Edit pro profile" variant="secondary" onPress={() => router.push('/pro-edit')} />
      ) : (
        <Button title={`Message ${name.split(' ')[0]}`} onPress={message} loading={busy} />
      )}
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}

      {pro.bio ? (
        <View style={{ gap: space.xs }}>
          <T variant="heading">About</T>
          <T>{pro.bio}</T>
        </View>
      ) : null}
      {pro.services ? (
        <View style={{ gap: space.xs }}>
          <T variant="heading">Services</T>
          <T>{pro.services}</T>
        </View>
      ) : null}

      {pro.work_photos.length ? (
        <View style={{ gap: space.sm }}>
          <T variant="heading">Work</T>
          <View style={styles.grid}>
            {pro.work_photos.map((url) => (
              <Image key={url} source={url} style={styles.work} contentFit="cover" accessibilityLabel={`Work by ${name}`} />
            ))}
          </View>
        </View>
      ) : null}

      <View style={{ gap: space.sm }}>
        <T variant="heading">Reviews</T>
        {reviews.length === 0 ? (
          <T style={{ color: colors.textMuted }}>No reviews yet. Neebos can rate a pro after choosing them on an ask.</T>
        ) : (
          reviews.map((r) => (
            <Card key={r.id}>
              <Stars rating={r.rating} count={1} single />
              {r.comment ? <T>{r.comment}</T> : null}
              <T variant="label">
                {r.reviewer?.display_name ?? 'A neebo'} · {timeAgo(r.created_at)}
              </T>
            </Card>
          ))
        )}
      </View>

      {!mine ? <SafetyNote>Agree the price and the work before the job starts. You pay the pro directly.</SafetyNote> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  work: { width: '31%', aspectRatio: 1, borderRadius: radius.md, backgroundColor: colors.sage },
});
