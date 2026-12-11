// The daily-habit pieces on Home: streak and points, and the Neebo Hour card.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, T } from '@/components/ui';
import { neeboHourState, streakStatus } from '@/lib/neebo-time';
import type { Profile } from '@/lib/types';
import { colors, radius, space } from '@/theme';

export const APRICOT_TINT = colors.apricotTint;

export function StreakRow({ profile }: { profile: Profile | null }) {
  const { days, doneToday } = streakStatus(profile);
  const points = profile?.points ?? 0;
  const hint =
    days === 0
      ? 'Start a streak: ask, give or help someone today.'
      : doneToday
        ? 'You’ve shown up today. See you tomorrow!'
        : 'Ask, give or help today to keep it going.';

  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/me')} style={styles.streak}>
      <View style={styles.row}>
        <View style={[styles.pill, days > 0 && { backgroundColor: APRICOT_TINT }]}>
          <Ionicons name={days > 0 ? 'flame' : 'flame-outline'} size={16} color={colors.navy} />
          <T variant="label" style={{ color: colors.navy }}>
            {days === 1 ? '1-day streak' : `${days}-day streak`}
          </T>
        </View>
        <View style={styles.pill}>
          <Ionicons name="star-outline" size={16} color={colors.navy} />
          <T variant="label" style={{ color: colors.navy }}>
            {points} {points === 1 ? 'point' : 'points'}
          </T>
        </View>
      </View>
      <T variant="label">{hint}</T>
    </Pressable>
  );
}

export function NeeboHourCard({ upcoming, onShowFreeStuff }: { upcoming: number; onShowFreeStuff: () => void }) {
  const state = neeboHourState();

  if (state.live) {
    return (
      <View style={[styles.card, { backgroundColor: APRICOT_TINT }]}>
        <View style={styles.row}>
          <Ionicons name="gift" size={22} color={colors.navy} />
          <T variant="heading">It’s Neebo Hour</T>
        </View>
        <T>Fresh free items just dropped near you. {state.minutesLeft} minutes left of the hour.</T>
        <Button title="See free stuff" variant="secondary" onPress={onShowFreeStuff} />
      </View>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: colors.sage }]}>
      <View style={styles.row}>
        <Ionicons name="time-outline" size={20} color={colors.navy} />
        <T variant="heading" style={{ fontSize: 17 }}>
          Neebo Hour · {state.isToday ? 'tonight' : 'tomorrow'} at 7pm
        </T>
      </View>
      <T style={{ color: colors.navy }}>
        {upcoming > 0
          ? `${upcoming} free ${upcoming === 1 ? 'item is' : 'items are'} dropping near you.`
          : 'New free items drop every evening. Got something to pass on? Drop it tonight.'}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  streak: { gap: space.xs },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space.sm,
    paddingVertical: 4,
    borderRadius: radius.sm,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  card: { borderRadius: radius.lg, padding: space.lg + 4, gap: space.sm },
});
