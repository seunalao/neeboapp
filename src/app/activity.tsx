import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { Card, Empty, T, type IconName } from '@/components/ui';
import { useUserId } from '@/lib/auth';
import { timeAgo } from '@/lib/location';
import { markRead, useNotificationCounts } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { colors, layout, space } from '@/theme';

type Item = {
  id: string;
  kind: 'response' | 'chosen' | 'new_ask' | 'message' | 'reward' | 'streak' | 'neebo_hour' | 'block' | 'support' | 'trip' | 'pay';
  title: string;
  body: string | null;
  url: string;
  read_at: string | null;
  created_at: string;
};

const ICONS: Record<Item['kind'], IconName> = {
  response: 'hand-right-outline',
  chosen: 'sparkles-outline',
  new_ask: 'megaphone-outline',
  message: 'chatbubble-outline',
  reward: 'star-outline',
  streak: 'flame-outline',
  neebo_hour: 'gift-outline',
  block: 'people-outline',
  support: 'shield-checkmark-outline',
  trip: 'walk-outline',
  pay: 'wallet-outline',
};

export default function Activity() {
  const userId = useUserId();
  const { refresh: refreshCounts } = useNotificationCounts();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    // Chat messages live in the Chats tab; this list is for everything else.
    const { data } = await supabase
      .from('notifications')
      .select('id, kind, title, body, url, read_at, created_at')
      .eq('user_id', userId)
      .neq('kind', 'message')
      .order('created_at', { ascending: false })
      .limit(100);
    setItems((data as Item[]) ?? []);
    setLoading(false);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function open(item: Item) {
    if (!item.read_at) markRead('id', item.id).then(refreshCounts);
    router.push(item.url as Href);
  }

  async function markAllRead() {
    await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', userId)
      .neq('kind', 'message')
      .is('read_at', null);
    await Promise.all([load(), refreshCounts()]);
  }

  const hasUnread = items.some((i) => !i.read_at);

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () =>
            hasUnread ? (
              <Pressable accessibilityRole="button" onPress={markAllRead} hitSlop={8}>
                <T variant="label" style={{ color: colors.tealText }}>
                  Mark all read
                </T>
              </Pressable>
            ) : null,
        }}
      />
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        style={{ backgroundColor: colors.background }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.teal} />}
        ListEmptyComponent={
          loading ? undefined : (
            <Empty
              icon="notifications-outline"
              title="Nothing yet"
              body="When neebos respond to you, choose you, or need your help, you’ll see it here."
            />
          )
        }
        renderItem={({ item }) => (
          <Card onPress={() => open(item)} tone={item.read_at ? 'white' : 'sage'}>
            <View style={styles.row}>
              <Ionicons name={ICONS[item.kind]} size={22} color={colors.navy} />
              <View style={{ flex: 1, gap: 2 }}>
                <T variant="heading" style={{ fontSize: 17 }}>
                  {item.title}
                </T>
                {item.body ? <T numberOfLines={2}>{item.body}</T> : null}
                <T variant="label">
                  {item.read_at ? '' : 'New · '}
                  {timeAgo(item.created_at)}
                </T>
              </View>
            </View>
          </Card>
        )}
      />
    </>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: layout.gutter, paddingTop: space.lg, paddingBottom: space.xxl * 2, gap: space.lg, width: '100%', maxWidth: 640, alignSelf: 'center' },
  row: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
});
