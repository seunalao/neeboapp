import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { Button, Card, ChipGroup, Field, SafetyNote, Screen, T } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { getApproxLocation } from '@/lib/location';
import { INTERESTS, ROLES, ROLES_WITH_TRADES, TRADES } from '@/lib/options';
import { registerForPush } from '@/lib/push';
import { friendlyError, supabase } from '@/lib/supabase';
import type { Block } from '@/lib/types';
import { colors, space } from '@/theme';

type Step = 'name' | 'roles' | 'trades' | 'interests' | 'home' | 'notify';

const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

export default function Onboarding() {
  const userId = useUserId();
  const { refreshProfile } = useAuth();

  const [step, setStep] = useState<Step>('name');
  const [name, setName] = useState('');
  const [roles, setRoles] = useState<string[]>([]);
  const [trades, setTrades] = useState<string[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [areaName, setAreaName] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [joinIds, setJoinIds] = useState<string[]>([]);
  const [suggested, setSuggested] = useState<Block[]>([]);
  const [notifyPush, setNotifyPush] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsTrades = roles.some((r) => ROLES_WITH_TRADES.includes(r));
  const steps: Step[] = ['name', 'roles', ...(needsTrades ? (['trades'] as Step[]) : []), 'interests', 'home', 'notify'];
  const index = steps.indexOf(step);

  // Suggest public Blocks in the area the person typed.
  useEffect(() => {
    const area = areaName.trim();
    if (step !== 'home' || area.length < 2) return;
    const t = setTimeout(async () => {
      const { data } = await supabase.from('blocks').select('*').eq('is_public', true).ilike('area_name', `%${area}%`).limit(6);
      setSuggested((data as Block[]) ?? []);
    }, 300);
    return () => clearTimeout(t);
  }, [areaName, step]);

  async function useMyLocation() {
    setLocating(true);
    try {
      const loc = await getApproxLocation();
      if (loc) {
        setCoords({ lat: loc.lat, lng: loc.lng });
        if (loc.areaName && !areaName) setAreaName(loc.areaName);
      } else {
        setError('Location is off. You can still type your area.');
      }
    } finally {
      setLocating(false);
    }
  }

  function canContinue(): boolean {
    switch (step) {
      case 'name':
        return name.trim().length > 0;
      case 'roles':
        return roles.length > 0;
      case 'home':
        return areaName.trim().length > 1;
      default:
        return true;
    }
  }

  async function finish() {
    setSaving(true);
    setError(null);
    try {
      for (const id of joinIds) {
        const { error: err } = await supabase.rpc('join_block', { target_block: id });
        if (err) throw err;
      }
      // Ask for notification permission here, right after they chose push, rather than out of the blue.
      if (notifyPush) await registerForPush();
      if (inviteCode.trim()) {
        const { error: err } = await supabase.rpc('join_block', { code: inviteCode.trim() });
        if (err) throw err;
      }
      const { error: err } = await supabase
        .from('profiles')
        .update({
          display_name: name.trim(),
          roles,
          trades: needsTrades ? trades : [],
          interests,
          area_name: areaName.trim(),
          approx_lat: coords?.lat ?? null,
          approx_lng: coords?.lng ?? null,
          notify_push: notifyPush,
          notify_email: notifyEmail,
          onboarded: true,
        })
        .eq('id', userId);
      if (err) throw err;
      await refreshProfile();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  function next() {
    setError(null);
    if (index === steps.length - 1) finish();
    else setStep(steps[index + 1]);
  }

  return (
    <Screen>
      <View style={styles.progress} accessibilityLabel={`Step ${index + 1} of ${steps.length}`}>
        {steps.map((s, i) => (
          <View key={s} style={[styles.dot, i <= index && { backgroundColor: colors.teal }]} />
        ))}
      </View>

      {step === 'name' && (
        <>
          <T variant="title">Welcome, neebo!</T>
          <T>Let’s get to know you. This takes under a minute.</T>
          <Field label="What should neebos call you?" placeholder="First name or nickname" value={name} onChangeText={setName} autoFocus maxLength={60} />
        </>
      )}

      {step === 'roles' && (
        <>
          <T variant="title">Who are you?</T>
          <T>Pick all that apply.</T>
          <ChipGroup options={ROLES} selected={roles} onToggle={(v) => setRoles(toggle(roles, v))} />
        </>
      )}

      {step === 'trades' && (
        <>
          <T variant="title">What do you do?</T>
          <T>When someone nearby asks for help in your trade, we’ll let you know.</T>
          <ChipGroup options={TRADES} selected={trades} onToggle={(v) => setTrades(toggle(trades, v))} />
        </>
      )}

      {step === 'interests' && (
        <>
          <T variant="title">What are you into?</T>
          <T>This shapes your feed. Pick as many as you like.</T>
          <ChipGroup options={INTERESTS} selected={interests} onToggle={(v) => setInterests(toggle(interests, v))} />
        </>
      )}

      {step === 'home' && (
        <>
          <T variant="title">Where’s home?</T>
          <Button title={coords ? 'Approximate location set' : 'Use my approximate location'} icon="navigate-outline" variant="secondary" onPress={useMyLocation} loading={locating} disabled={!!coords} />
          <Field label="Your area" placeholder="e.g. Yaba, Lekki Phase 1, UNILAG" value={areaName} onChangeText={setAreaName} maxLength={80} />
          <SafetyNote>Neebos only ever see your rough area, like “about 2 km, Yaba”. Never your address.</SafetyNote>

          {suggested.length > 0 && areaName.trim().length >= 2 && (
            <View style={{ gap: space.sm }}>
              <T variant="heading">Blocks in {areaName.trim()}</T>
              {suggested.map((b) => (
                <Card key={b.id} onPress={() => setJoinIds(toggle(joinIds, b.id))} tone={joinIds.includes(b.id) ? 'sage' : 'white'}>
                  <T variant="heading">{b.name}</T>
                  <T variant="label">{joinIds.includes(b.id) ? 'Will join' : 'Tap to join'}</T>
                </Card>
              ))}
            </View>
          )}
          <Field
            label="Got an invite code for a Block? (optional)"
            placeholder="e.g. 7K2QXA"
            autoCapitalize="characters"
            value={inviteCode}
            onChangeText={setInviteCode}
            maxLength={6}
            hint="A Block is a group of neebos: your estate, campus hall, association or squad."
          />
        </>
      )}

      {step === 'notify' && (
        <>
          <T variant="title">How should we reach you?</T>
          <T>We’ll tell you when someone responds to you, or needs what you have.</T>
          <Card>
            <View style={styles.switchRow}>
              <T>Push notifications</T>
              <Switch value={notifyPush} onValueChange={setNotifyPush} trackColor={{ true: colors.teal }} />
            </View>
            <View style={styles.switchRow}>
              <T>Email</T>
              <Switch value={notifyEmail} onValueChange={setNotifyEmail} trackColor={{ true: colors.teal }} />
            </View>
          </Card>
          <SafetyNote>
            Neebo house rules: chat in the app, meet in public places, never pay before you see it. Asking for cash on a free item gets you banned.
          </SafetyNote>
        </>
      )}

      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}

      <View style={{ gap: space.sm }}>
        <Button title={index === steps.length - 1 ? "Let's go" : 'Continue'} onPress={next} disabled={!canContinue()} loading={saving} />
        {index > 0 ? <Button title="Back" variant="quiet" onPress={() => setStep(steps[index - 1])} /> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: 'row', gap: 6 },
  dot: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.border },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
});
