// Find a pro: trusted artisans, technicians and professionals near you.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { ProCard, type ProListing } from '@/components/pro';
import { Chip, Empty, Field, SafetyNote, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { PRO_TRADES } from '@/lib/options';
import { supabase } from '@/lib/supabase';
import { colors, layout, space } from '@/theme';

const OTHERS = 'Others';

export default function Pros() {
  const { profile } = useAuth();
  const [trade, setTrade] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [pros, setPros] = useState<ProListing[]>([]);
  const [loading, setLoading] = useState(true);
  const lat = profile?.approx_lat ?? null;
  const lng = profile?.approx_lng ?? null;
  const others = trade === OTHERS;

  // Search a moment after typing stops, not on every key.
  useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim()), 400);
    return () => clearTimeout(t);
  }, [typed]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.rpc('find_pros', {
      only_trade: others ? null : trade,
      my_lat: lat,
      my_lng: lng,
      radius_km: 20,
      search: others && search ? search : null,
    });
    setPros((data as ProListing[]) ?? []);
    setLoading(false);
  }, [trade, others, search, lat, lng]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  function choose(t: string) {
    setTrade(trade === t ? null : t);
  }

  const looking = others ? search : trade;

  return (
    <FlatList
      style={{ backgroundColor: colors.background }}
      data={pros}
      keyExtractor={(p) => p.user_id}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.teal} />}
      ListHeaderComponent={
        <View style={{ gap: space.md }}>
          <T style={{ color: colors.textMuted }}>Pros within 20 km, best rated by neighbours first.</T>
          <View style={styles.chips}>
            {[...PRO_TRADES, OTHERS].map((t) => (
              <Chip key={t} label={t} selected={trade === t} onPress={() => choose(t)} />
            ))}
          </View>
          {others ? (
            <Field
              label="What kind of pro do you need?"
              value={typed}
              onChangeText={setTyped}
              placeholder="e.g. Photographer, Painter, Event planner"
              autoFocus
              autoCapitalize="words"
              returnKeyType="search"
              maxLength={60}
            />
          ) : null}
          <SafetyNote>Ratings come from neebos who used them through Neebo. You pay pros directly, so agree the price before work starts.</SafetyNote>
        </View>
      }
      ListEmptyComponent={
        loading ? undefined : (
          <Empty
            icon="construct-outline"
            title={looking ? `No ${looking.toLowerCase()} pros nearby yet` : others ? 'Type the kind of pro you need' : 'No pros nearby yet'}
            body={
              others && !search
                ? 'We’ll look through pros’ trades, business names and the services they list.'
                : 'Post an ask for the service you need. Neighbours can point you to someone good.'
            }
          />
        )
      }
      renderItem={({ item }) => <ProCard pro={item} />}
    />
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: layout.gutter, paddingTop: space.lg, paddingBottom: space.xxl * 2, gap: space.lg, width: '100%', maxWidth: 640, alignSelf: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
