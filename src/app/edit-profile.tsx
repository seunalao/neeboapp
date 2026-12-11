import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button, ChipGroup, Field, SafetyNote, Screen, T } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { getApproxLocation } from '@/lib/location';
import { INTERESTS, ROLES, ROLES_WITH_TRADES, TRADES } from '@/lib/options';
import { EMAIL_PATTERN, loadMyEmail, saveMyEmail } from '@/lib/private-details';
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
  const [email, setEmail] = useState('');
  const [emailLoaded, setEmailLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadMyEmail().then((e) => {
      setEmail(e ?? '');
      setEmailLoaded(true);
    });
  }, []);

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

  async function save() {
    const cleanEmail = email.trim();
    if (cleanEmail && !EMAIL_PATTERN.test(cleanEmail)) {
      setError('That email doesn’t look right. Check it and try again.');
      return;
    }
    setBusy(true);
    setError(null);
    if (emailLoaded) {
      const { error: emailErr } = await saveMyEmail(userId, cleanEmail || null);
      if (emailErr) {
        setBusy(false);
        setError(friendlyError(emailErr));
        return;
      }
    }
    const { error: err } = await supabase
      .from('profiles')
      .update({
        display_name: name.trim(),
        area_name: area.trim(),
        roles,
        trades: needsTrades ? trades : [],
        interests,
        ...(coords ? { approx_lat: coords.lat, approx_lng: coords.lng } : {}),
      })
      .eq('id', userId);
    setBusy(false);
    if (err) {
      setError(friendlyError(err));
      return;
    }
    await refreshProfile();
    if (router.canGoBack()) router.back();
    else router.replace('/me');
  }

  return (
    <Screen edges={[]}>
      <Field label="Name" value={name} onChangeText={setName} maxLength={60} />
      <Field
        label="Email (optional)"
        hint="Only you can see it. We’ll use it for email updates when they arrive."
        value={email}
        onChangeText={setEmail}
        editable={emailLoaded}
        placeholder={emailLoaded ? 'you@example.com' : 'Loading…'}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        maxLength={254}
      />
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
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title="Save" onPress={save} loading={busy} disabled={!name.trim() || area.trim().length < 2} />
    </Screen>
  );
}

