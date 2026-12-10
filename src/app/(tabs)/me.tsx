import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Screen, T, Tag } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { space } from '@/theme';

export default function Me() {
  const { profile, signOut } = useAuth();
  const userId = useUserId();
  const [stats, setStats] = useState({ asks: 0, gives: 0, helped: 0 });

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const [asks, gives, helped] = await Promise.all([
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', userId).eq('kind', 'ask'),
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', userId).eq('kind', 'give'),
          supabase.from('responses').select('id', { count: 'exact', head: true }).eq('responder_id', userId).eq('status', 'chosen'),
        ]);
        setStats({ asks: asks.count ?? 0, gives: gives.count ?? 0, helped: helped.count ?? 0 });
      })();
    }, [userId]),
  );

  if (!profile) return null;

  return (
    <Screen>
      <T variant="title">{profile.display_name}</T>
      {profile.area_name ? <T variant="label">{profile.area_name}</T> : null}

      <View style={styles.stats}>
        <Stat value={stats.asks} label="Asks" />
        <Stat value={stats.gives} label="Gives" />
        <Stat value={stats.helped} label="Times you neebed" />
      </View>

      {profile.roles.length ? (
        <View style={styles.tags}>
          {profile.roles.map((r) => (
            <Tag key={r} label={r} />
          ))}
          {profile.trades.map((t) => (
            <Tag key={t} label={t} tone="apricot" />
          ))}
        </View>
      ) : null}

      <Button title="Edit profile" icon="create-outline" variant="secondary" onPress={() => router.push('/edit-profile')} />

      <Card tone="sage">
        <T variant="heading">Neebo house rules</T>
        <T>• Chat in the app. Your number stays hidden.</T>
        <T>• Neebos only see your rough area, never your address.</T>
        <T>• Never pay before you see it.</T>
        <T>• Asks are never for cash. Asking for cash on a free item gets you banned.</T>
        <T>• Meet in public places and tell someone you trust where you’re going.</T>
      </Card>

      <Button title="Sign out" variant="quiet" onPress={signOut} />
    </Screen>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <Card style={{ flex: 1, alignItems: 'center' }}>
      <T variant="title">{value}</T>
      <T variant="label" style={{ textAlign: 'center' }}>
        {label}
      </T>
    </Card>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: space.sm },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
});

