// Chat with the Neebo team. Staff open the same screen with ?user=<id> to answer someone.
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, T } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { timeAgo } from '@/lib/location';
import { markRead, useNotificationCounts } from '@/lib/notifications';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors, fonts, radius, space } from '@/theme';

type SupportMessage = { id: string; thread_user_id: string; sender_id: string; from_staff: boolean; body: string; created_at: string };

export default function Support() {
  const params = useLocalSearchParams<{ user?: string; name?: string; about?: string }>();
  const userId = useUserId();
  const { profile } = useAuth();
  const thread = params.user ?? userId;
  const asStaff = thread !== userId;
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [status, setStatus] = useState<'open' | 'resolved'>('open');
  const [draft, setDraft] = useState(params.about ? `About ${params.about}: ` : '');
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<FlatList<SupportMessage>>(null);
  const { refresh: refreshCounts } = useNotificationCounts();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!asStaff) await supabase.rpc('open_support');
      const [{ data }, { data: t }] = await Promise.all([
        supabase.from('support_messages').select('*').eq('thread_user_id', thread).order('created_at'),
        supabase.from('support_threads').select('status').eq('user_id', thread).maybeSingle(),
      ]);
      if (cancelled) return;
      setMessages((data as SupportMessage[]) ?? []);
      if (t) setStatus((t as { status: 'open' | 'resolved' }).status);
      supabase.rpc('mark_support_read', { thread }).then();
      if (!asStaff) markRead('kind', 'support').then(refreshCounts);
    })();

    const channel = supabase
      .channel(`support:${thread}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_messages', filter: `thread_user_id=eq.${thread}` }, (payload) => {
        const msg = payload.new as SupportMessage;
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        supabase.rpc('mark_support_read', { thread }).then();
      })
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [thread, asStaff, refreshCounts]);

  async function send() {
    const body = draft.trim();
    if (!body) return;
    setDraft('');
    setError(null);
    const { data, error: err } = await supabase.from('support_messages').insert({ thread_user_id: thread, body }).select().single();
    if (err) {
      setError(friendlyError(err));
      setDraft(body);
      return;
    }
    const msg = data as SupportMessage;
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
  }

  async function toggleResolved() {
    const next = status === 'open' ? 'resolved' : 'open';
    const { error: err } = await supabase.rpc('set_support_status', { thread, new_status: next });
    if (err) setError(friendlyError(err));
    else setStatus(next);
  }

  const suspended = !asStaff && profile?.suspended_until && new Date(profile.suspended_until) > new Date();

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ title: asStaff ? (params.name ?? 'Support') : 'Help and support' }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.list}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          ListHeaderComponent={
            <View style={{ gap: space.md, marginBottom: space.sm }}>
              {asStaff ? (
                <Button
                  title={status === 'open' ? 'Mark resolved' : 'Reopen'}
                  icon={status === 'open' ? 'checkmark-done-outline' : 'refresh-outline'}
                  variant="secondary"
                  onPress={toggleResolved}
                />
              ) : (
                <Card tone="sage">
                  <View style={styles.teamRow}>
                    <Ionicons name="shield-checkmark-outline" size={22} color={colors.navy} />
                    <T variant="heading">The Neebo team</T>
                  </View>
                  <T>Questions, problems with a neebo, or a report you want to follow up? Tell us here. We usually reply within a day.</T>
                  <T variant="label">For emergencies, call 112 first.</T>
                </Card>
              )}
              {suspended ? (
                <Card>
                  <T variant="heading">Your account is on hold</T>
                  <T>
                    Until {new Date(profile!.suspended_until!).toLocaleDateString('en-NG', { day: 'numeric', month: 'long' })}
                    {profile?.suspension_reason ? `. Reason: ${profile.suspension_reason}` : ''}. If you think this is a mistake, tell us below.
                  </T>
                </Card>
              ) : null}
            </View>
          }
          renderItem={({ item }) => {
            const mine = item.sender_id === userId;
            return (
              <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                {!mine ? (
                  <T variant="label" style={{ color: colors.tealText }}>
                    {item.from_staff ? 'Neebo team' : (params.name ?? 'Neebo user')}
                  </T>
                ) : null}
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
            placeholder={asStaff ? 'Reply as the Neebo team' : 'Message the Neebo team'}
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
  list: { padding: space.lg, gap: space.sm },
  teamRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  bubble: { maxWidth: '80%', borderRadius: radius.lg, paddingHorizontal: space.md, paddingVertical: space.sm, gap: 2 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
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
