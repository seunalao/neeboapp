import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Empty, T } from '@/components/ui';
import { useUserId } from '@/lib/auth';
import { timeAgo } from '@/lib/location';
import { supabase } from '@/lib/supabase';
import { colors, layout, space } from '@/theme';

type ChatRow = {
  id: string;
  title: string;
  otherName: string;
  lastMessage: string | null;
  lastAt: string;
  unread: boolean;
};

export default function Chats() {
  const userId = useUserId();
  const [rows, setRows] = useState<ChatRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: mine } = await supabase
      .from('conversation_members')
      .select('conversation_id, last_read_at, conversations(id, last_message_at, post:posts(title))')
      .eq('user_id', userId);
    type Mine = { conversation_id: string; last_read_at: string; conversations: { id: string; last_message_at: string; post: { title: string } | null } | null };
    const memberships = (mine ?? []) as unknown as Mine[];
    const ids = memberships.map((m) => m.conversation_id);
    if (ids.length === 0) {
      setRows([]);
      setLoading(false);
      return;
    }

    const [{ data: others }, { data: messages }] = await Promise.all([
      supabase.from('conversation_members').select('conversation_id, profiles(display_name)').in('conversation_id', ids).neq('user_id', userId),
      supabase.from('messages').select('conversation_id, body, created_at').in('conversation_id', ids).order('created_at', { ascending: false }).limit(300),
    ]);

    const nameFor = new Map<string, string>();
    for (const o of (others ?? []) as unknown as { conversation_id: string; profiles: { display_name: string | null } | null }[]) {
      nameFor.set(o.conversation_id, o.profiles?.display_name ?? 'A neebo');
    }
    const lastFor = new Map<string, string>();
    for (const m of (messages ?? []) as { conversation_id: string; body: string }[]) {
      if (!lastFor.has(m.conversation_id)) lastFor.set(m.conversation_id, m.body);
    }

    setRows(
      memberships
        .filter((m) => m.conversations)
        .map((m) => ({
          id: m.conversation_id,
          title: m.conversations!.post?.title ?? 'Direct message',
          otherName: nameFor.get(m.conversation_id) ?? 'A neebo',
          lastMessage: lastFor.get(m.conversation_id) ?? null,
          lastAt: m.conversations!.last_message_at,
          unread: new Date(m.conversations!.last_message_at) > new Date(m.last_read_at),
        }))
        .sort((a, b) => b.lastAt.localeCompare(a.lastAt)),
    );
    setLoading(false);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.background }}>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.teal} />}
        ListHeaderComponent={<T variant="title">Chats</T>}
        ListEmptyComponent={
          loading ? undefined : (
            <Empty icon="chatbubbles-outline" title="No chats yet" body="When you respond to an ask or a give, or someone responds to yours, the chat appears here." />
          )
        }
        renderItem={({ item }) => (
          <Card onPress={() => router.push({ pathname: '/chat/[id]', params: { id: item.id } })}>
            <View style={styles.rowBetween}>
              <T variant="heading" style={{ flex: 1 }} numberOfLines={1}>
                {item.otherName}
              </T>
              <T variant="label">{timeAgo(item.lastAt)}</T>
            </View>
            <T variant="label" numberOfLines={1}>
              Re: {item.title}
            </T>
            {item.lastMessage ? (
              <T numberOfLines={1} style={item.unread ? { fontFamily: 'DMSans_600SemiBold' } : { color: colors.textMuted }}>
                {item.unread ? '● New · ' : ''}
                {item.lastMessage}
              </T>
            ) : null}
          </Card>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: layout.gutter, paddingTop: space.lg, paddingBottom: layout.tabBarSpace, gap: space.lg, width: '100%', maxWidth: 640, alignSelf: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
});
