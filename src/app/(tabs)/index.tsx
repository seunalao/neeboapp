import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { NeeboHourCard, StreakRow } from '@/components/daily';
import { OnHoldNotice } from '@/components/on-hold';
import { ActiveTripBanner } from '@/components/trip-banner';
import { PostCard } from '@/components/post-card';
import { Button, Card, Chip, Empty, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useNotificationCounts } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import type { PostKind } from '@/lib/types';
import { useFeed } from '@/lib/use-feed';
import { colors, fonts, layout, space } from '@/theme';

type Filter = PostKind | 'market' | null;

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function Home() {
  const { profile, refreshProfile } = useAuth();
  // "Market" will hold sale posts. They stay out of "Everything", which is about giving and helping.
  const [filter, setFilter] = useState<Filter>(null);
  const market = filter === 'market';
  const { posts, loading, error, reload } = useFeed({ kind: market ? null : filter });
  const [giveOpen, setGiveOpen] = useState(false);
  const [sellNudge, setSellNudge] = useState(false);
  const { activity } = useNotificationCounts();
  const [upcoming, setUpcoming] = useState(0);

  const lat = profile?.approx_lat ?? null;
  const lng = profile?.approx_lng ?? null;
  // Streak and points change on the server, so pick them up whenever Home is shown.
  useFocusEffect(
    useCallback(() => {
      refreshProfile();
      supabase.rpc('neebo_hour_upcoming', { my_lat: lat, my_lng: lng }).then(({ data }) => setUpcoming((data as number) ?? 0));
    }, [refreshProfile, lat, lng]),
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.background }}>
      <FlatList
        data={market ? [] : posts}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => <PostCard post={item} />}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={!market && loading} onRefresh={reload} tintColor={colors.teal} />}
        ListHeaderComponent={
          <View style={{ gap: space.xl, paddingBottom: space.xs }}>
            <View style={styles.header}>
              <View style={{ gap: space.sm, flex: 1 }}>
                <View style={styles.area}>
                  <Ionicons name="location-outline" size={15} color={colors.tealText} />
                  <T variant="label" style={{ color: colors.tealText }}>
                    {profile?.area_name ?? 'Your area'}
                  </T>
                </View>
                <T variant="title">
                  {greeting()}, {profile?.display_name ?? 'neebo'}!
                </T>
                <StreakRow profile={profile} />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={activity > 0 ? `Activity, ${activity} new` : 'Activity'}
                hitSlop={8}
                onPress={() => router.push('/activity')}
                style={styles.bell}>
                <Ionicons name={activity > 0 ? 'notifications' : 'notifications-outline'} size={24} color={colors.navy} />
                {activity > 0 ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{activity > 9 ? '9+' : activity}</Text>
                  </View>
                ) : null}
              </Pressable>
            </View>

            <OnHoldNotice />
            <ActiveTripBanner />

            <View style={styles.actions}>
              <Button
                title="Ask"
                icon="hand-left-outline"
                style={{ flex: 1 }}
                onPress={() => router.push({ pathname: '/compose', params: { kind: 'ask' } })}
              />
              <Button
                title="Give"
                icon={giveOpen ? 'chevron-up' : 'gift-outline'}
                variant="secondary"
                style={[{ flex: 1 }, giveOpen && { borderColor: colors.primary }]}
                onPress={() => {
                  setGiveOpen(!giveOpen);
                  setSellNudge(false);
                }}
              />
            </View>

            {giveOpen ? (
              <View style={styles.giveMenu}>
                <View style={styles.actions}>
                  <Button
                    title="Give free"
                    icon="gift-outline"
                    variant="secondary"
                    style={{ flex: 1 }}
                    onPress={() => {
                      setGiveOpen(false);
                      router.push({ pathname: '/compose', params: { kind: 'give' } });
                    }}
                  />
                  <Button title="Sell" icon="pricetag-outline" variant="secondary" style={{ flex: 1 }} onPress={() => setSellNudge(true)} />
                </View>
                {sellNudge ? (
                  <Card tone="sage">
                    <View style={styles.nudgeHead}>
                      <Ionicons name="storefront-outline" size={22} color={colors.navy} />
                      <T variant="heading" style={{ flex: 1 }}>
                        Selling is coming soon
                      </T>
                    </View>
                    <T>Soon you’ll be able to sell to neighbours in Market. Until then, you can give it away free and earn Neebo Points.</T>
                  </Card>
                ) : null}
              </View>
            ) : null}

            <Button title="Find a trusted pro nearby" icon="construct-outline" variant="quiet" onPress={() => router.push('/pros')} />

            <NeeboHourCard upcoming={upcoming} onShowFreeStuff={() => setFilter('give')} />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll} contentContainerStyle={styles.filters}>
              <Chip label="Everything" selected={filter === null} onPress={() => setFilter(null)} />
              <Chip label="Asks" selected={filter === 'ask'} onPress={() => setFilter('ask')} />
              <Chip label="Free stuff" selected={filter === 'give'} onPress={() => setFilter('give')} />
              <Chip label="Market" selected={market} onPress={() => setFilter('market')} />
            </ScrollView>
            {error && !market ? <T style={{ color: colors.danger }}>{error}</T> : null}
          </View>
        }
        ListEmptyComponent={
          market ? (
            <Empty
              icon="storefront-outline"
              title="Market is coming soon"
              body="A place to buy and sell with neighbours. For now, Neebo is about asking, giving and helping each other."
            />
          ) : loading ? undefined : (
            <Empty
              icon="leaf-outline"
              title="It's quiet around here"
              body="Be the first. Ask for something you need, or pass on something you no longer use."
            />
          )
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: layout.gutter, paddingTop: space.xl, paddingBottom: layout.tabBarSpace, gap: space.lg, width: '100%', maxWidth: 640, alignSelf: 'center' },
  area: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  actions: { flexDirection: 'row', gap: space.md },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  bell: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: colors.apricot,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: fonts.label, fontSize: 11, color: colors.onApricot },
  // The chips scroll sideways, running to the screen edges.
  filterScroll: { marginHorizontal: -layout.gutter, flexGrow: 0 },
  filters: { flexDirection: 'row', gap: space.sm, paddingHorizontal: layout.gutter },
  giveMenu: { gap: space.md, marginTop: -space.md },
  nudgeHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
