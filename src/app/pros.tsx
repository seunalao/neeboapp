// Find a pro: trusted artisans, technicians and professionals near you.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { ProCard, type ProListing } from '@/components/pro';
import { ChipGroup, Empty, SafetyNote, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { TRADES } from '@/lib/options';
import { supabase } from '@/lib/supabase';
import { colors, layout, space } from '@/theme';

const TRADE_OPTIONS = TRADES.filter((t) => t !== 'Other');

export default function Pros() {
  const { profile } = useAuth();
  const [trade, setTrade] = useState<string | null>(null);
  const [pros, setPros] = useState<ProListing[]>([]);
  const [loading, setLoading] = useState(true);
  const lat = profile?.approx_lat ?? null;
  const lng = profile?.approx_lng ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.rpc('find_pros', { only_trade: trade, my_lat: lat, my_lng: lng, radius_km: 20 });
    setPros((data as ProListing[]) ?? []);
    setLoading(false);
  }, [trade, lat, lng]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <FlatList
      style={{ backgroundColor: colors.background }}
      data={pros}
      keyExtractor={(p) => p.user_id}
      contentContainerStyle={styles.list}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.teal} />}
      ListHeaderComponent={
        <View style={{ gap: space.md }}>
          <T style={{ color: colors.textMuted }}>Pros within 20 km, best rated by neighbours first.</T>
          <ChipGroup options={TRADE_OPTIONS} selected={trade ? [trade] : []} onToggle={(t) => setTrade(trade === t ? null : t)} />
          <SafetyNote>Ratings come from neebos who used them through Neebo. You pay pros directly, so agree the price before work starts.</SafetyNote>
        </View>
      }
      ListEmptyComponent={
        loading ? undefined : (
          <Empty
            icon="construct-outline"
            title={trade ? `No ${trade.toLowerCase()} pros nearby yet` : 'No pros nearby yet'}
            body="Post an ask for the service you need. Neighbours can point you to someone good."
          />
        )
      }
      renderItem={({ item }) => <ProCard pro={item} />}
    />
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: layout.gutter, paddingTop: space.lg, paddingBottom: space.xxl * 2, gap: space.lg, width: '100%', maxWidth: 640, alignSelf: 'center' },
});
