import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TrustBadges } from '@/components/badges';
import { SafetyNote, T } from '@/components/ui';
import { useUserId } from '@/lib/auth';
import { useTrustBadges } from '@/lib/badges';
import { markRead as markNotificationsRead, useNotificationCounts } from '@/lib/notifications';
import { setActiveConversation } from '@/lib/push';
import { timeAgo } from '@/lib/location';
import { friendlyError, supabase } from '@/lib/supabase';
import type { Message } from '@/lib/types';
import { colors, fonts, radius, space } from '@/theme';

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useUserId();
  const [messages, setMessages] = useState<Message[]>([]);
  const [other, setOther] = useState<{ id: string; name: string } | null>(null);
  const [postInfo, setPostInfo] = useState<{ id: string; title: string } | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<FlatList<Message>>(null);
  const { refresh: refreshCounts } = useNotificationCounts();
  const badges = useTrustBadges([other?.id]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const [{ data: msgs }, { data: members }, { data: convo }] = await Promise.all([
        supabase.from('messages').select('*').eq('conversation_id', id).order('created_at'),
        supabase.from('conversation_members').select('user_id, profiles(display_name)').eq('conversation_id', id),
        supabase.from('conversations').select('post:posts(id, title)').eq('id', id).maybeSingle(),
      ]);
      if (cancelled) return;
      setMessages((msgs as Message[]) ?? []);
      const o = ((members ?? []) as unknown as { user_id: string; profiles: { display_name: string | null } | null }[]).find((m) => m.user_id !== userId);
      if (o) setOther({ id: o.user_id, name: o.profiles?.display_name ?? 'A neebo' });
      setPostInfo(((convo as unknown as { post: { id: string; title: string } | null } | null)?.post) ?? null);
      markRead();
    }

    function markRead() {
      supabase.from('conversation_members').update({ last_read_at: new Date().toISOString() }).eq('conversation_id', id).eq('user_id', userId).then();
      markNotificationsRead('conversation_id', id).then(refreshCounts);
    }

    setActiveConversation(id);
    load();

    const channel = supabase
      .channel(`chat:${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}` }, (payload) => {
        const msg = payload.new as Message;
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        markRead();
      })
      .subscribe();

    return () => {
      cancelled = true;
      setActiveConversation(null);
      supabase.removeChannel(channel);
    };
  }, [id, userId, refreshCounts]);

  async function send() {
    const body = draft.trim();
    if (!body) return;
    setDraft('');
    setError(null);
    const { data, error: err } = await supabase.from('messages').insert({ conversation_id: id, body }).select().single();
    if (err) {
      setError(friendlyError(err));
      setDraft(body);
      return;
    }
    const msg = data as Message;
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
  }

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen
        options={{
          title: other?.name ?? 'Chat',
          headerRight: () =>
            other ? (
              <View style={styles.headerActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Share my trip"
                  hitSlop={12}
                  onPress={() => router.push({ pathname: '/trip/new', params: { conversationId: id, name: other.name } })}>
                  <Ionicons name="shield-checkmark-outline" size={22} color={colors.navy} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Report this person"
                  hitSlop={12}
                  onPress={() => router.push({ pathname: '/report', params: { userId: other.id, conversationId: id } })}>
                  <Ionicons name="flag-outline" size={22} color={colors.navy} />
                </Pressable>
              </View>
            ) : null,
        }}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.list}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          ListHeaderComponent={
            <View style={{ gap: space.sm, marginBottom: space.sm }}>
              {postInfo ? (
                <Pressable onPress={() => router.push({ pathname: '/post/[id]', params: { id: postInfo.id } })}>
                  <T variant="label" style={{ color: colors.tealText }}>
                    About: {postInfo.title} ›
                  </T>
                </Pressable>
              ) : null}
              <SafetyNote>Keep the chat here. Meet in a public place, share your trip (shield button above) with someone you trust, and never pay before you see it.</SafetyNote>
              {other ? <TrustBadges badges={badges[other.id]} /> : null}
            </View>
          }
          renderItem={({ item }) => {
            if (item.sender_id === null) {
              return (
                <View style={styles.system}>
                  <Ionicons name="sparkles" size={16} color={colors.navy} />
                  <T variant="label" style={{ color: colors.navy, flex: 1 }}>
                    {item.body}
                  </T>
                </View>
              );
            }
            const mine = item.sender_id === userId;
            return (
              <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                <T style={mine ? { color: colors.onPrimary } : undefined}>{item.body}</T>
                <T variant="label" style={[{ fontSize: 11 }, mine && { color: colors.onPrimaryMuted }]}>
                  {timeAgo(item.created_at)}
                </T>
              </View>
            );
          }}
        />
        {error ? <T style={{ color: colors.danger, paddingHorizontal: space.lg }}>{error}</T> : null}
        <View style={styles.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Message"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Message"
            style={styles.input}
            multiline
            maxLength={2000}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={send} style={styles.send} disabled={!draft.trim()}>
            <Ionicons name="send" size={20} color={colors.onPrimary} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  headerActions: { flexDirection: 'row', gap: space.lg },
  list: { padding: space.lg, gap: space.sm },
  bubble: { maxWidth: '80%', borderRadius: radius.lg, paddingHorizontal: space.md, paddingVertical: space.sm, gap: 2 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  system: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: colors.apricotTint,
    borderRadius: radius.md,
    padding: space.md,
    maxWidth: '90%',
  },
  composer: {
    flexDirection: 'row',
    gap: space.sm,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'flex-end',
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    fontFamily: fonts.body,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.background,
  },
  send: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});
