// Share my trip: tell neebos you trust where you're going and when you'll be back.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Chip, Field, SafetyNote, Screen, T } from '@/components/ui';
import { useUserId } from '@/lib/auth';
import { fetchMyNeebos, type Neebo } from '@/lib/my-blocks';
import { shareText } from '@/lib/share';
import { friendlyError, supabase } from '@/lib/supabase';
import { tripMessage } from '@/lib/trip';
import { colors, space } from '@/theme';

const DURATIONS = [
  { label: '30 min', minutes: 30 },
  { label: '1 hour', minutes: 60 },
  { label: '2 hours', minutes: 120 },
  { label: '3 hours', minutes: 180 },
  { label: '5 hours', minutes: 300 },
];
const MAX_GUARDIANS = 5;

export default function NewTrip() {
  const { conversationId, name } = useLocalSearchParams<{ conversationId?: string; name?: string }>();
  const userId = useUserId();
  const [place, setPlace] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [neebos, setNeebos] = useState<Neebo[]>([]);
  const [guardians, setGuardians] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchMyNeebos(userId).then(setNeebos);
  }, [userId]);

  function toggle(id: string) {
    setGuardians((list) => (list.includes(id) ? list.filter((g) => g !== id) : list.length < MAX_GUARDIANS ? [...list, id] : list));
  }

  async function start(alsoShare: boolean) {
    if (place.trim().length < 2) {
      setError('Where are you going? A landmark or street is enough.');
      return;
    }
    setBusy(true);
    setError(null);
    const backBy = new Date(Date.now() + minutes * 60_000);
    const { data, error: err } = await supabase.rpc('start_trip', {
      place: place.trim(),
      back_by: backBy.toISOString(),
      guardians,
      conversation: conversationId ?? null,
    });
    setBusy(false);
    if (err) {
      setError(friendlyError(err));
      return;
    }
    if (alsoShare) await shareText(tripMessage({ place: place.trim(), meetingName: name ?? null, backBy }));
    router.replace({ pathname: '/trip/[id]', params: { id: data as string } });
  }

  return (
    <Screen edges={[]}>
      <T style={{ color: colors.textMuted }}>
        {name ? `Meeting ${name}? ` : ''}Tell people you trust where you’re going. If you don’t check in by the time you choose, we’ll alert them and you.
      </T>

      <Field label="Where are you going?" value={place} onChangeText={setPlace} maxLength={160} placeholder="e.g. Shoprite, Ikeja City Mall entrance" />

      <View style={{ gap: space.sm }}>
        <T variant="label" style={{ color: colors.text }}>
          I’ll be back within
        </T>
        <View style={styles.wrap}>
          {DURATIONS.map((d) => (
            <Chip key={d.minutes} label={d.label} selected={minutes === d.minutes} onPress={() => setMinutes(d.minutes)} />
          ))}
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <T variant="label" style={{ color: colors.text }}>
          Neebos to tell ({guardians.length}/{MAX_GUARDIANS})
        </T>
        {neebos.length === 0 ? (
          <T variant="label">Join a Block to pick neebos here. You can still tell someone on WhatsApp below.</T>
        ) : (
          <View style={styles.wrap}>
            {neebos.map((n) => (
              <Chip key={n.id} label={n.display_name ?? 'A neebo'} selected={guardians.includes(n.id)} onPress={() => toggle(n.id)} />
            ))}
          </View>
        )}
      </View>

      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title="Start trip" icon="shield-checkmark-outline" onPress={() => start(false)} loading={busy} />
      <Button title="Start and tell someone on WhatsApp" icon="logo-whatsapp" variant="secondary" onPress={() => start(true)} disabled={busy} />
      <SafetyNote>Meet in a busy public place in daylight. For emergencies, call 112.</SafetyNote>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
