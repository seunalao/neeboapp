import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { APRICOT_TINT } from '@/components/daily';
import { Card, T } from '@/components/ui';
import { useUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { lagosClock, type Trip } from '@/lib/trip';
import { colors, space } from '@/theme';

/** While you're on a trip, Home keeps the check-in one tap away. */
export function ActiveTripBanner() {
  const userId = useUserId();
  const [trip, setTrip] = useState<Trip | null>(null);

  useFocusEffect(
    useCallback(() => {
      supabase
        .from('trips')
        .select('*')
        .eq('user_id', userId)
        .in('status', ['active', 'overdue'])
        .order('created_at', { ascending: false })
        .limit(1)
        .then(({ data }) => setTrip(((data as Trip[] | null) ?? [])[0] ?? null));
    }, [userId]),
  );

  if (!trip) return null;
  const overdue = trip.status === 'overdue';
  return (
    <Card
      onPress={() => router.push({ pathname: '/trip/[id]', params: { id: trip.id } })}
      style={{ backgroundColor: overdue ? APRICOT_TINT : colors.sage, borderColor: overdue ? APRICOT_TINT : colors.sage }}>
      <View style={styles.row}>
        <Ionicons name={overdue ? 'alert-circle-outline' : 'walk-outline'} size={24} color={colors.navy} />
        <View style={{ flex: 1 }}>
          <T variant="heading">{overdue ? 'Are you back safe?' : 'You’re on a trip'}</T>
          <T variant="label" style={{ color: colors.navy }}>
            {trip.place} · back by {lagosClock(new Date(trip.back_by))}. Tap to check in.
          </T>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
