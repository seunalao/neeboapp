import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { Card, Chip, Screen, T } from '@/components/ui';
import type { IconName } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { BUILD_LABEL } from '@/lib/build';
import { CURRENCIES } from '@/lib/pay';
import { useMyEmail } from '@/lib/private-details';
import { pushSupported, registerForPush } from '@/lib/push';
import { friendlyError, supabase } from '@/lib/supabase';
import { readThemePref, reloadForTheme, themeAppliesOnReload, writeThemePref, type ThemePref } from '@/lib/theme-pref';
import { colors, fonts, space } from '@/theme';

const THEMES: { value: ThemePref; label: string }[] = [
  { value: 'system', label: 'Match my phone' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export default function Settings() {
  const userId = useUserId();
  const { profile, refreshProfile } = useAuth();
  const email = useMyEmail();
  const [theme, setTheme] = useState<ThemePref>(readThemePref);
  const [themeNote, setThemeNote] = useState<string | null>(null);
  const [notifyPush, setNotifyPush] = useState(profile?.notify_push ?? true);
  const [notifyEmail, setNotifyEmail] = useState(profile?.notify_email ?? false);
  const [currency, setCurrency] = useState<string | null>(profile?.display_currency ?? null);
  const [pushNote, setPushNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPro, setIsPro] = useState(false);
  const [isStaff, setIsStaff] = useState(false);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const { count } = await supabase.from('pro_profiles').select('user_id', { count: 'exact', head: true }).eq('user_id', userId);
        setIsPro((count ?? 0) > 0);
        const { data: staff } = await supabase.rpc('is_staff');
        setIsStaff(staff === true);
      })();
    }, [userId]),
  );

  async function save(change: { notify_push?: boolean; notify_email?: boolean; display_currency?: string | null }) {
    setError(null);
    const { error: err } = await supabase.from('profiles').update(change).eq('id', userId);
    if (err) {
      setError(friendlyError(err));
      return false;
    }
    refreshProfile();
    return true;
  }

  function chooseTheme(next: ThemePref) {
    if (next === theme) return;
    setTheme(next);
    writeThemePref(next);
    if (themeAppliesOnReload) reloadForTheme();
    else setThemeNote('Close and reopen Neebo to see the new look.');
  }

  async function togglePush(on: boolean) {
    setNotifyPush(on);
    setPushNote(null);
    if (!(await save({ notify_push: on }))) {
      setNotifyPush(!on);
      return;
    }
    if (!on) return;
    const status = await registerForPush();
    if (status === 'denied') setPushNote('Notifications are blocked for Neebo. Turn them on in your phone’s Settings.');
    else if (status === 'unsupported') setPushNote(pushSupported ? 'Push notifications need a real phone.' : 'Push notifications work in the phone app. Here you’ll see them in Activity.');
    else if (status === 'not_configured' || status === 'error') setPushNote('We couldn’t set up notifications on this phone. Please try again later.');
  }

  async function toggleEmail(on: boolean) {
    setNotifyEmail(on);
    if (!(await save({ notify_email: on }))) setNotifyEmail(!on);
  }

  async function chooseCurrency(code: string | null) {
    const before = currency;
    setCurrency(code);
    if (!(await save({ display_currency: code }))) setCurrency(before);
  }

  return (
    <Screen edges={[]}>
      <Section title="Appearance">
        <Card>
          <View style={styles.chips}>
            {THEMES.map((t) => (
              <Chip key={t.value} label={t.label} selected={theme === t.value} onPress={() => chooseTheme(t.value)} />
            ))}
          </View>
          <T variant="label">{themeNote ?? 'Dark mode is easier on the eyes at night.'}</T>
        </Card>
      </Section>

      <Section title="Notifications">
        <Card>
          <SwitchRow
            title="Push notifications"
            note="Responses, messages, and asks you can help with"
            value={notifyPush}
            onChange={togglePush}
          />
          <SwitchRow
            title="Email"
            note={email ? `To ${email}. Coming soon.` : 'Add your email in Edit profile first.'}
            value={notifyEmail}
            onChange={toggleEmail}
            disabled={!email && !notifyEmail}
          />
        </Card>
        {pushNote ? <T variant="label" style={{ color: colors.text }}>{pushNote}</T> : null}
      </Section>

      <Section title="Pay">
        <Card>
          <T>Also show prices in</T>
          <T variant="label">For neebos abroad. Pay shows a rough price next to the naira amount; you’re still charged in naira.</T>
          <View style={styles.chips}>
            <Chip label="Naira only" selected={!currency} onPress={() => chooseCurrency(null)} />
            {CURRENCIES.map((c) => (
              <Chip key={c.code} label={`${c.symbol} ${c.code}`} selected={currency === c.code} onPress={() => chooseCurrency(c.code)} />
            ))}
          </View>
        </Card>
      </Section>

      <Section title="Account">
        <Card style={{ paddingVertical: space.xs }}>
          <LinkRow icon="create-outline" title="Edit profile" note="Name, area, email, what you do" onPress={() => router.push('/edit-profile')} />
          <LinkRow
            icon="construct-outline"
            title={isPro ? 'My pro page' : 'Go pro'}
            note={isPro ? 'See what neighbours see' : 'Offer a service so neighbours can find, message and rate you'}
            onPress={() => (isPro ? router.push({ pathname: '/pro/[id]', params: { id: userId } }) : router.push('/pro-edit'))}
          />
          <LinkRow icon="chatbubbles-outline" title="Help and support" note="Chat with the Neebo team" onPress={() => router.push('/support')} last={!isStaff} />
          {isStaff ? <LinkRow icon="shield-checkmark-outline" title="Neebo team tools" onPress={() => router.push('/staff')} last /> : null}
        </Card>
      </Section>

      <Section title="Privacy">
        <Card tone="sage">
          <T>• Your phone number and email are only shown to you.</T>
          <T>• Neebos only see your name, rough area and what you choose to share.</T>
          <T>• Chats happen in the app, so your number stays hidden.</T>
        </Card>
      </Section>

      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <T variant="label" style={{ textAlign: 'center' }}>
        Neebo {BUILD_LABEL}
      </T>
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <T variant="heading">{title}</T>
      {children}
    </View>
  );
}

function SwitchRow({
  title,
  note,
  value,
  onChange,
  disabled,
}: {
  title: string;
  note: string;
  value: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.switchRow}>
      <View style={{ flex: 1 }}>
        <T>{title}</T>
        <T variant="label">{note}</T>
      </View>
      <Switch accessibilityLabel={title} value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: colors.teal }} />
    </View>
  );
}

function LinkRow({ icon, title, note, onPress, last }: { icon: IconName; title: string; note?: string; onPress: () => void; last?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.linkRow, !last && styles.divider, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={22} color={colors.navy} />
      <View style={{ flex: 1 }}>
        <T style={{ fontFamily: fonts.label }}>{title}</T>
        {note ? <T variant="label">{note}</T> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, minHeight: 52 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
