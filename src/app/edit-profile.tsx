import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { CURRENCIES } from '@/lib/pay';
import { Button, Card, Chip, ChipGroup, Field, SafetyNote, Screen, T } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { getApproxLocation } from '@/lib/location';
import { INTERESTS, ROLES, ROLES_WITH_TRADES, TRADES } from '@/lib/options';
import { pushSupported, registerForPush } from '@/lib/push';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors, space } from '@/theme';

const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

export default function EditProfile() {
  const userId = useUserId();
  const { profile, refreshProfile } = useAuth();
  const [name, setName] = useState(profile?.display_name ?? '');
  const [area, setArea] = useState(profile?.area_name ?? '');
  const [roles, setRoles] = useState<string[]>(profile?.roles ?? []);
  const [trades, setTrades] = useState<string[]>(profile?.trades ?? []);
  const [interests, setInterests] = useState<string[]>(profile?.interests ?? []);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [notifyPush, setNotifyPush] = useState(profile?.notify_push ?? true);
  const [notifyEmail, setNotifyEmail] = useState(profile?.notify_email ?? false);
  const [currency, setCurrency] = useState<string | null>(profile?.display_currency ?? null);
  const [pushNote, setPushNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsTrades = roles.some((r) => ROLES_WITH_TRADES.includes(r));

  async function relocate() {
    const loc = await getApproxLocation();
    if (!loc) {
      setError('Location is off. You can still type your area.');
      return;
    }
    setCoords({ lat: loc.lat, lng: loc.lng });
    if (loc.areaName) setArea(loc.areaName);
  }

  async function togglePush(on: boolean) {
    setNotifyPush(on);
    setPushNote(null);
    if (!on) return;
    const status = await registerForPush();
    if (status === 'denied') setPushNote('Notifications are blocked for Neebo. Turn them on in your phone’s Settings.');
    else if (status === 'unsupported') setPushNote(pushSupported ? 'Push notifications need a real phone.' : 'Push notifications work in the phone app. Here you’ll see them in Activity.');
    else if (status === 'not_configured' || status === 'error') setPushNote('We couldn’t set up notifications on this phone. Please try again later.');
  }

  async function save() {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase
      .from('profiles')
      .update({
        display_name: name.trim(),
        area_name: area.trim(),
        roles,
        trades: needsTrades ? trades : [],
        interests,
        notify_push: notifyPush,
        notify_email: notifyEmail,
        display_currency: currency,
        ...(coords ? { approx_lat: coords.lat, approx_lng: coords.lng } : {}),
      })
      .eq('id', userId);
    setBusy(false);
    if (err) {
      setError(friendlyError(err));
      return;
    }
    await refreshProfile();
    router.back();
  }

  return (
    <Screen edges={[]}>
      <Field label="Name" value={name} onChangeText={setName} maxLength={60} />
      <Field label="Area" value={area} onChangeText={setArea} maxLength={80} />
      <Button title={coords ? 'Approximate location updated' : 'Update my approximate location'} icon="navigate-outline" variant="secondary" onPress={relocate} />
      <SafetyNote>Neebos only see your rough area, never your address.</SafetyNote>
      <View style={{ gap: space.sm }}>
        <T variant="heading">Who are you?</T>
        <ChipGroup options={ROLES} selected={roles} onToggle={(v) => setRoles(toggle(roles, v))} />
      </View>
      {needsTrades ? (
        <View style={{ gap: space.sm }}>
          <T variant="heading">What do you do?</T>
          <ChipGroup options={TRADES} selected={trades} onToggle={(v) => setTrades(toggle(trades, v))} />
        </View>
      ) : null}
      <View style={{ gap: space.sm }}>
        <T variant="heading">What are you into?</T>
        <ChipGroup options={INTERESTS} selected={interests} onToggle={(v) => setInterests(toggle(interests, v))} />
      </View>
      <View style={{ gap: space.sm }}>
        <T variant="heading">Notifications</T>
        <Card>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <T>Push notifications</T>
              <T variant="label">Responses, messages, and asks you can help with</T>
            </View>
            <Switch accessibilityLabel="Push notifications" value={notifyPush} onValueChange={togglePush} trackColor={{ true: colors.teal }} />
          </View>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <T>Email</T>
              <T variant="label">Coming soon</T>
            </View>
            <Switch accessibilityLabel="Email" value={notifyEmail} onValueChange={setNotifyEmail} trackColor={{ true: colors.teal }} />
          </View>
        </Card>
        {pushNote ? <T variant="label" style={{ color: colors.text }}>{pushNote}</T> : null}
      </View>
      <View style={{ gap: space.sm }}>
        <T variant="heading">Also show prices in</T>
        <T variant="label">For neebos abroad. Pay shows a rough price next to the naira amount; you’re still charged in naira.</T>
        <View style={styles.chips}>
          <Chip label="Naira only" selected={!currency} onPress={() => setCurrency(null)} />
          {CURRENCIES.map((c) => (
            <Chip key={c.code} label={`${c.symbol} ${c.code}`} selected={currency === c.code} onPress={() => setCurrency(c.code)} />
          ))}
        </View>
      </View>
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title="Save" onPress={save} loading={busy} disabled={!name.trim() || area.trim().length < 2} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, minHeight: 52 },
});
