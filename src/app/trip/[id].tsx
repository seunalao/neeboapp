// A trip in progress. The traveller checks in here; neebos looking out for them see the status.
import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { APRICOT_TINT } from '@/components/daily';
import { Button, Card, Empty, Loading, SafetyNote, Screen, T } from '@/components/ui';
import { useUserId } from '@/lib/auth';
import { markRead, useNotificationCounts } from '@/lib/notifications';
import { shareText } from '@/lib/share';
import { friendlyError, supabase } from '@/lib/supabase';
import { lagosClock, type Trip, tripMessage } from '@/lib/trip';
import { colors, space } from '@/theme';

type TripRow = Trip & { traveller: { display_name: string | null } | null; trip_guardians: { profiles: { display_name: string | null } | null }[] };

export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useUserId();
  const { refresh: refreshCounts } = useNotificationCounts();
  const [trip, setTrip] = useState<TripRow | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('trips')
      .select('*, traveller:profiles!trips_user_id_fkey(display_name), trip_guardians(profiles(display_name))')
      .eq('id', id)
      .maybeSingle();
    setTrip((data as TripRow | null) ?? null);
    markRead('kind', 'trip').then(refreshCounts);
  }, [id, refreshCounts]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function run(fn: string, args: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc(fn, args);
    setBusy(false);
    if (err) setError(friendlyError(err));
    else load();
  }

  if (trip === undefined) return <Loading />;
  if (trip === null)
    return (
      <Screen edges={[]}>
        <Empty icon="shield-outline" title="Trip not found" body="It may have been removed, or it wasn’t shared with you." />
      </Screen>
    );

  const mine = trip.user_id === userId;
  const traveller = trip.traveller?.display_name ?? 'Your neebo';
  const backBy = new Date(trip.back_by);
  const live = trip.status === 'active' || trip.status === 'overdue';
  const guardians = trip.trip_guardians.map((g) => g.profiles?.display_name).filter(Boolean) as string[];

  const statusCard = {
    active: { bg: colors.sage, icon: 'walk-outline' as const, title: mine ? 'You’re on a trip' : `${traveller} is on a trip` },
    overdue: { bg: APRICOT_TINT, icon: 'alert-circle-outline' as const, title: mine ? 'You haven’t checked in' : `${traveller} hasn’t checked in` },
    safe: { bg: colors.sage, icon: 'checkmark-circle-outline' as const, title: mine ? 'You’re back safe' : `${traveller} is back safe` },
    cancelled: { bg: colors.white, icon: 'close-circle-outline' as const, title: 'Trip cancelled' },
  }[trip.status];

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Trip' }} />
      <Card style={{ backgroundColor: statusCard.bg, borderColor: statusCard.bg }}>
        <View style={styles.row}>
          <Ionicons name={statusCard.icon} size={26} color={colors.navy} />
          <T variant="heading" style={{ flex: 1 }}>
            {statusCard.title}
          </T>
        </View>
        <T>
          Going to {trip.place}
          {trip.meeting_name ? ` to meet ${trip.meeting_name}` : ''}.
        </T>
        <T variant="label" style={{ color: colors.navy }}>
          {trip.status === 'safe' && trip.ended_at
            ? `Checked in at ${lagosClock(new Date(trip.ended_at))}`
            : `Back by ${lagosClock(backBy)}`}
        </T>
      </Card>

      {mine && live ? (
        <>
          <Button title="I’m back safe" icon="checkmark-circle-outline" onPress={() => run('end_trip', { target_trip: trip.id })} loading={busy} />
          <View style={styles.row}>
            <Button
              title="+30 min"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => run('extend_trip', { target_trip: trip.id, new_back_by: new Date(Math.max(Date.now(), backBy.getTime()) + 30 * 60_000).toISOString() })}
            />
            <Button
              title="+1 hour"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => run('extend_trip', { target_trip: trip.id, new_back_by: new Date(Math.max(Date.now(), backBy.getTime()) + 60 * 60_000).toISOString() })}
            />
          </View>
          <Button
            title="Tell someone on WhatsApp"
            icon="logo-whatsapp"
            variant="secondary"
            onPress={() => shareText(tripMessage({ place: trip.place, meetingName: trip.meeting_name, backBy }))}
          />
          {trip.conversation_id ? (
            <Button title="Back to the chat" icon="chatbubble-outline" variant="quiet" onPress={() => router.push({ pathname: '/chat/[id]', params: { id: trip.conversation_id! } })} />
          ) : null}
          <Button title="Cancel trip" variant="quiet" onPress={() => run('end_trip', { target_trip: trip.id, cancelled: true })} />
        </>
      ) : null}

      {!mine && trip.status === 'overdue' ? (
        <Card>
          <T variant="heading">What to do</T>
          <T>• Message or call {traveller}.</T>
          <T>• If you can’t reach them, contact someone close to them.</T>
          <T>• If you think they’re in danger, call 112.</T>
          <Button
            title={`Message ${traveller}`}
            icon="chatbubble-outline"
            variant="secondary"
            onPress={async () => {
              const { data, error: err } = await supabase.rpc('start_chat', { other_user: trip.user_id });
              if (err) setError(friendlyError(err));
              else router.push({ pathname: '/chat/[id]', params: { id: data as string } });
            }}
          />
        </Card>
      ) : null}

      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}

      <View style={{ gap: space.xs }}>
        <T variant="label" style={{ color: colors.text }}>
          Looking out
        </T>
        <T>{guardians.length ? guardians.join(', ') : mine ? 'Only you. Tell someone on WhatsApp too.' : 'You'}</T>
      </View>

      <SafetyNote>For emergencies, call 112. Neebo alerts aren’t an emergency service.</SafetyNote>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
