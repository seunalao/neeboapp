import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Button, ChipGroup, Field, Screen, T } from '@/components/ui';
import { lagosDay, parseTime } from '@/lib/neebo-time';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors, space } from '@/theme';

const TIMES = [
  { value: '08:00', label: '8am' },
  { value: '10:00', label: '10am' },
  { value: '12:00', label: 'Noon' },
  { value: '14:00', label: '2pm' },
  { value: '16:00', label: '4pm' },
  { value: '18:00', label: '6pm' },
  { value: '19:00', label: '7pm' },
  { value: '20:00', label: '8pm' },
];

/** The next 14 days in Lagos, labelled Today, Tomorrow, then e.g. "Sat 14 Dec". */
function upcomingDays() {
  const today = lagosDay();
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    const value = d.toISOString().slice(0, 10);
    const label =
      i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    return { value, label };
  });
}

export default function NewPlan() {
  const { blockId } = useLocalSearchParams<{ blockId: string }>();
  const days = useMemo(() => upcomingDays(), []);
  const [title, setTitle] = useState('');
  const [day, setDay] = useState(days[1].value);
  const [time, setTime] = useState('16:00');
  const [customTime, setCustomTime] = useState('');
  const [place, setPlace] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (title.trim().length < 3) return setError('What’s the plan?');
    const hhmm = customTime.trim() ? parseTime(customTime) : time;
    if (!hhmm) return setError('Enter a time like 4:30pm.');
    // Lagos is UTC+1 all year.
    const startsAt = new Date(`${day}T${hhmm}:00+01:00`);
    if (startsAt.getTime() < Date.now()) return setError('That time has already passed.');
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from('plans').insert({
      block_id: blockId,
      title: title.trim(),
      place: place.trim() || null,
      details: details.trim() || null,
      starts_at: startsAt.toISOString(),
    });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else router.back();
  }

  return (
    <Screen edges={[]}>
      <Field label="What’s the plan?" placeholder="e.g. Estate clean-up, Saturday football, Owambe at Ada’s" value={title} onChangeText={setTitle} maxLength={120} autoFocus />
      <View style={{ gap: space.sm }}>
        <T variant="label" style={{ color: colors.text }}>
          Day
        </T>
        <ChipGroup options={days} selected={[day]} onToggle={setDay} />
      </View>
      <View style={{ gap: space.sm }}>
        <T variant="label" style={{ color: colors.text }}>
          Time
        </T>
        <ChipGroup
          options={TIMES}
          selected={customTime.trim() ? [] : [time]}
          onToggle={(t) => {
            setTime(t);
            setCustomTime('');
          }}
        />
        <Field label="Or another time" placeholder="e.g. 4:30pm" value={customTime} onChangeText={setCustomTime} maxLength={8} />
      </View>
      <Field label="Where? (optional)" placeholder="e.g. Main gate, Block C car park" value={place} onChangeText={setPlace} maxLength={120} />
      <Field label="Details (optional)" value={details} onChangeText={setDetails} multiline maxLength={1000} />
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title="Post plan" onPress={create} loading={busy} />
    </Screen>
  );
}
