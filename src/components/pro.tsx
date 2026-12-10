import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Card, Field, T, Tag } from '@/components/ui';
import { describeDistance } from '@/lib/location';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors, radius, space } from '@/theme';

export type ProListing = {
  user_id: string;
  display_name: string | null;
  business_name: string | null;
  trade: string;
  area_name: string | null;
  distance_km: number | null;
  rating_avg: number | null;
  rating_count: number;
  jobs_done: number;
  association: string | null;
  association_confirmed: boolean;
  photo_url: string | null;
};

/** Stars with the number written out too, so the rating never relies on the icons alone. */
export function Stars({ rating, count, size = 14, single = false }: { rating: number | null; count: number; size?: number; single?: boolean }) {
  if (!count || rating == null) return <T variant="label">No ratings yet</T>;
  return (
    <View style={styles.row} accessibilityLabel={single ? `${rating} out of 5` : `Rated ${rating} out of 5 from ${count} ${count === 1 ? 'review' : 'reviews'}`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Ionicons
          key={i}
          name={rating >= i ? 'star' : rating >= i - 0.5 ? 'star-half' : 'star-outline'}
          size={size}
          color={colors.navy}
        />
      ))}
      <T variant="label" style={{ color: colors.text }}>
        {single ? `${rating}/5` : `${Number(rating).toFixed(1)} (${count})`}
      </T>
    </View>
  );
}

export function StarPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <View style={[styles.row, { gap: space.sm }]} accessibilityRole="adjustable" accessibilityValue={{ min: 1, max: 5, now: value }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Pressable key={i} accessibilityRole="button" accessibilityLabel={`${i} ${i === 1 ? 'star' : 'stars'}`} hitSlop={6} onPress={() => onChange(i)}>
          <Ionicons name={value >= i ? 'star' : 'star-outline'} size={32} color={colors.navy} />
        </Pressable>
      ))}
    </View>
  );
}

export function AssociationTag({ name, confirmed }: { name: string | null; confirmed: boolean }) {
  if (!name) return null;
  return confirmed ? (
    <Tag icon="checkmark-circle-outline" label={`Member: ${name}`} tone="navy" />
  ) : (
    <Tag label={`${name} (not yet confirmed)`} />
  );
}

export function ProCard({ pro }: { pro: ProListing }) {
  return (
    <Card onPress={() => router.push({ pathname: '/pro/[id]', params: { id: pro.user_id } })}>
      <View style={styles.main}>
        {pro.photo_url ? (
          <Image source={pro.photo_url} style={styles.photo} contentFit="cover" />
        ) : (
          <View style={[styles.photo, styles.placeholder]}>
            <Ionicons name="construct-outline" size={28} color={colors.navy} />
          </View>
        )}
        <View style={{ flex: 1, gap: 4 }}>
          <T variant="heading" numberOfLines={1}>
            {pro.business_name || pro.display_name || 'A neebo'}
          </T>
          <T variant="label">
            {[pro.trade, pro.business_name ? pro.display_name : null, describeDistance(pro.distance_km, pro.area_name)].filter(Boolean).join(' · ')}
          </T>
          <Stars rating={pro.rating_avg} count={pro.rating_count} />
          {pro.jobs_done > 0 ? <T variant="label">{pro.jobs_done} {pro.jobs_done === 1 ? 'job' : 'jobs'} done through Neebo</T> : null}
        </View>
      </View>
      <AssociationTag name={pro.association} confirmed={pro.association_confirmed} />
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  main: { flexDirection: 'row', gap: space.md },
  photo: { width: 72, height: 72, borderRadius: radius.md, backgroundColor: colors.sage },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
});

/** Shown to the person who posted an ask, once they've chosen a pro for it. */
export function RatePro({ responseId, name }: { responseId: string; name: string }) {
  const [stars, setStars] = useState(0);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from('reviews')
      .select('rating, comment')
      .eq('response_id', responseId)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        setStars(data.rating);
        setNote(data.comment ?? '');
        setSaved(true);
      });
  }, [responseId]);

  async function submit() {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc('review_pro', { target_response: responseId, stars, note: note.trim() || null });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else setSaved(true);
  }

  return (
    <Card>
      <T variant="heading">{saved ? `You rated ${name}` : `How did ${name} do?`}</T>
      <T variant="label">Your rating helps neighbours find good pros. You can change it later.</T>
      <StarPicker
        value={stars}
        onChange={(v) => {
          setStars(v);
          setSaved(false);
        }}
      />
      {stars > 0 && !saved ? (
        <>
          <Field label="Add a few words (optional)" value={note} onChangeText={setNote} maxLength={500} placeholder="e.g. Came on time and fixed it in an hour" />
          <Button title="Save rating" onPress={submit} loading={busy} />
        </>
      ) : null}
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
    </Card>
  );
}

/** Small tag on a responder who has a pro profile; opens their pro page. */
export function ProBadge({ userId, pro }: { userId: string; pro: { trade: string; rating_avg: number | null; rating_count: number } }) {
  const rating = pro.rating_count && pro.rating_avg != null ? ` · ${Number(pro.rating_avg).toFixed(1)}★ (${pro.rating_count})` : '';
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/pro/[id]', params: { id: userId } })}>
      <Tag icon="construct-outline" label={`Pro · ${pro.trade}${rating}`} />
    </Pressable>
  );
}
