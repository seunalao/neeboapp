// A Block's group chat, with polls and plans as cards.
import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PlanCard, PollCard, type Plan, type Poll, type PollTally, type Rsvp } from '@/components/talk-cards';
import { Empty, T } from '@/components/ui';
import { useUserId } from '@/lib/auth';
import { timeAgo } from '@/lib/location';
import { useNotificationCounts } from '@/lib/notifications';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors, fonts, radius, space } from '@/theme';

type BlockMessage = {
  id: string;
  sender_id: string | null;
  kind: 'text' | 'poll' | 'plan';
  body: string;
  poll_id: string | null;
  plan_id: string | null;
  created_at: string;
};

function confirm(title: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(title)) onYes();
    return;
  }
  Alert.alert(title, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: onYes }]);
}

export default function BlockTalk() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useUserId();
  const { refresh: refreshCounts } = useNotificationCounts();
  const [blockName, setBlockName] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<BlockMessage[]>([]);
  const [polls, setPolls] = useState<Record<string, Poll>>({});
  const [tallies, setTallies] = useState<Record<string, PollTally>>({});
  const [myVotes, setMyVotes] = useState<Record<string, number>>({});
  const [plans, setPlans] = useState<Record<string, Plan>>({});
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notMember, setNotMember] = useState(false);
  const listRef = useRef<FlatList<BlockMessage>>(null);

  const markRead = useCallback(async () => {
    await Promise.all([
      supabase.from('block_members').update({ last_read_at: new Date().toISOString() }).eq('block_id', id).eq('user_id', userId),
      supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('url', `/talk/${id}`).is('read_at', null),
    ]);
    refreshCounts();
  }, [id, userId, refreshCounts]);

  const loadCards = useCallback(async () => {
    const [{ data: ps }, { data: results }, { data: votes }, { data: pls }] = await Promise.all([
      supabase.from('polls').select('id, question, options, closes_at, created_by').eq('block_id', id),
      supabase.rpc('poll_results', { target_block: id }),
      supabase.from('poll_votes').select('poll_id, option_index').eq('user_id', userId),
      supabase.from('plans').select('*, plan_rsvps(user_id, status, profiles(display_name))').eq('block_id', id),
    ]);
    setPolls(Object.fromEntries(((ps ?? []) as Poll[]).map((p) => [p.id, p])));
    const t: Record<string, PollTally> = {};
    for (const r of (results ?? []) as { poll_id: string; option_index: number; votes: number }[]) {
      t[r.poll_id] = { ...(t[r.poll_id] ?? {}), [r.option_index]: Number(r.votes) };
    }
    setTallies(t);
    setMyVotes(Object.fromEntries(((votes ?? []) as { poll_id: string; option_index: number }[]).map((v) => [v.poll_id, v.option_index])));
    setPlans(Object.fromEntries(((pls ?? []) as unknown as Plan[]).map((p) => [p.id, p])));
  }, [id, userId]);

  const load = useCallback(async () => {
    const [{ data: block }, { data: members }, { data: msgs }] = await Promise.all([
      supabase.from('blocks').select('name').eq('id', id).maybeSingle(),
      supabase.from('block_members').select('user_id, role, profiles(display_name)').eq('block_id', id),
      supabase.from('block_messages').select('*').eq('block_id', id).order('created_at', { ascending: false }).limit(200),
    ]);
    type Member = { user_id: string; role: string; profiles: { display_name: string | null } | null };
    const memberRows = (members ?? []) as unknown as Member[];
    if (!memberRows.some((m) => m.user_id === userId)) {
      setNotMember(true);
      return;
    }
    setBlockName((block as { name: string } | null)?.name ?? 'Block');
    setIsAdmin(memberRows.some((m) => m.user_id === userId && m.role === 'admin'));
    setNames(Object.fromEntries(memberRows.map((m) => [m.user_id, m.profiles?.display_name ?? 'A neebo'])));
    setMessages(((msgs ?? []) as BlockMessage[]).reverse());
    await loadCards();
    markRead();
  }, [id, userId, loadCards, markRead]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    const channel = supabase
      .channel(`block-talk:${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'block_messages', filter: `block_id=eq.${id}` }, (payload) => {
        const msg = payload.new as BlockMessage;
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        if (msg.kind !== 'text') loadCards();
        markRead();
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'block_messages' }, (payload) => {
        const gone = (payload.old as { id?: string }).id;
        if (gone) setMessages((prev) => prev.filter((m) => m.id !== gone));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [id, loadCards, markRead]);

  async function send() {
    const body = draft.trim();
    if (!body) return;
    setDraft('');
    setError(null);
    const { data, error: err } = await supabase.from('block_messages').insert({ block_id: id, body }).select().single();
    if (err) {
      setError(friendlyError(err));
      setDraft(body);
      return;
    }
    const msg = data as BlockMessage;
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
  }

  async function vote(pollId: string, option: number) {
    setMyVotes((v) => ({ ...v, [pollId]: option }));
    const { error: err } = await supabase.rpc('vote', { target_poll: pollId, choice: option });
    if (err) setError(friendlyError(err));
    loadCards();
  }

  async function rsvp(planId: string, status: Rsvp['status']) {
    const { error: err } = await supabase.rpc('rsvp', { target_plan: planId, answer: status });
    if (err) setError(friendlyError(err));
    loadCards();
  }

  function remove(m: BlockMessage) {
    confirm(m.sender_id === userId ? 'Remove your message?' : 'Remove this message for everyone?', async () => {
      // Removing a poll or plan card removes the poll or plan itself.
      const table = m.kind === 'poll' ? 'polls' : m.kind === 'plan' ? 'plans' : 'block_messages';
      const target = m.kind === 'poll' ? m.poll_id : m.kind === 'plan' ? m.plan_id : m.id;
      const { error: err } = await supabase.from(table).delete().eq('id', target!);
      if (err) setError(friendlyError(err));
      else setMessages((prev) => prev.filter((x) => x.id !== m.id));
    });
  }

  if (notMember) return <Empty icon="lock-closed-outline" title="Members only" body="Join this Block to see its chat." />;

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ title: blockName ? `${blockName} chat` : 'Block chat' }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.list}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={
            <Empty icon="chatbubbles-outline" title="Say hello" body="This chat is for members of the Block. Start with “Good morning, my neebos!”" />
          }
          renderItem={({ item }) => {
            const mine = item.sender_id === userId;
            const canRemove = mine || isAdmin;
            const who = mine ? 'You' : item.sender_id ? (names[item.sender_id] ?? 'A neebo') : 'Neebo';
            const meta = `${who} · ${timeAgo(item.created_at)}`;

            if (item.kind === 'poll' && item.poll_id && polls[item.poll_id]) {
              const p = polls[item.poll_id];
              return (
                <Pressable onLongPress={canRemove ? () => remove(item) : undefined} style={{ gap: 4 }}>
                  <PollCard poll={p} tally={tallies[p.id] ?? {}} myVote={myVotes[p.id] ?? null} onVote={(o) => vote(p.id, o)} />
                  <T variant="label">{meta}</T>
                </Pressable>
              );
            }
            if (item.kind === 'plan' && item.plan_id && plans[item.plan_id]) {
              return (
                <Pressable onLongPress={canRemove ? () => remove(item) : undefined} style={{ gap: 4 }}>
                  <PlanCard plan={plans[item.plan_id]} myId={userId} onRsvp={(s) => rsvp(item.plan_id!, s)} />
                  <T variant="label">{meta}</T>
                </Pressable>
              );
            }
            if (item.kind !== 'text') return null;
            return (
              <Pressable
                onLongPress={canRemove ? () => remove(item) : undefined}
                accessibilityHint={canRemove ? 'Long press to remove' : undefined}
                style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                {!mine ? (
                  <T variant="label" style={{ color: colors.navy, fontFamily: fonts.button }}>
                    {who}
                  </T>
                ) : null}
                <T style={mine ? { color: colors.onPrimary } : undefined}>{item.body}</T>
                <T variant="label" style={[{ fontSize: 11 }, mine && { color: colors.onPrimaryMuted }]}>
                  {timeAgo(item.created_at)}
                </T>
              </Pressable>
            );
          }}
        />
        {error ? <T style={{ color: colors.danger, paddingHorizontal: space.lg }}>{error}</T> : null}
        <View style={styles.tools}>
          <Pressable accessibilityRole="button" style={styles.tool} onPress={() => router.push({ pathname: '/new-poll', params: { blockId: id } })}>
            <Ionicons name="stats-chart-outline" size={16} color={colors.navy} />
            <T variant="label" style={{ color: colors.navy }}>
              Poll
            </T>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.tool} onPress={() => router.push({ pathname: '/new-plan', params: { blockId: id } })}>
            <Ionicons name="calendar-outline" size={16} color={colors.navy} />
            <T variant="label" style={{ color: colors.navy }}>
              Plan
            </T>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.tool} onPress={() => router.push({ pathname: '/compose', params: { kind: 'ask', blockId: id } })}>
            <Ionicons name="hand-left-outline" size={16} color={colors.navy} />
            <T variant="label" style={{ color: colors.navy }}>
              Ask
            </T>
          </Pressable>
        </View>
        <View style={styles.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Message the Block"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Message the Block"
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
  list: { padding: space.lg, gap: space.md, flexGrow: 1 },
  bubble: { maxWidth: '82%', borderRadius: radius.lg, paddingHorizontal: space.md, paddingVertical: space.sm, gap: 2 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  tools: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.md, paddingTop: space.sm, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.border },
  tool: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space.md,
    minHeight: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.sage,
  },
  composer: { flexDirection: 'row', gap: space.sm, padding: space.md, backgroundColor: colors.white, alignItems: 'flex-end' },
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
