import { Image } from 'expo-image';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';

import { TrustBadges } from '@/components/badges';
import { BillCard } from '@/components/bill-form';
import { ProBadge, RatePro } from '@/components/pro';
import { Button, Card, Empty, Field, Loading, SafetyNote, Screen, T, Tag } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { useTrustBadges } from '@/lib/badges';
import { describeDistance, distanceKm, timeAgo } from '@/lib/location';
import { isPendingDrop } from '@/lib/neebo-time';
import { useNotificationCounts } from '@/lib/notifications';
import { categoryLabel } from '@/lib/options';
import { friendlyError, supabase } from '@/lib/supabase';
import type { Audience, PostKind, PostStatus, Response } from '@/lib/types';
import { colors, radius, space } from '@/theme';

type PostDetail = {
  id: string;
  author_id: string;
  kind: PostKind;
  category: string;
  trade: string | null;
  title: string;
  body: string | null;
  photo_url: string | null;
  audience: Audience;
  status: PostStatus;
  neebo_hour: boolean;
  visible_from: string;
  hidden_at: string | null;
  hidden_reason: string | null;
  area_name: string | null;
  approx_lat: number | null;
  approx_lng: number | null;
  created_at: string;
  author: { display_name: string | null } | null;
  block: { id: string; name: string } | null;
};

type ProSummary = { user_id: string; trade: string; rating_avg: number | null; rating_count: number };

function confirm(title: string, message: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onYes();
    return;
  }
  Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Yes', onPress: onYes }]);
}

export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useUserId();
  const { profile } = useAuth();
  const [post, setPost] = useState<PostDetail | null>(null);
  const [responses, setResponses] = useState<Response[]>([]);
  const [pros, setPros] = useState<Record<string, ProSummary>>({});
  const [missing, setMissing] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { refresh: refreshCounts } = useNotificationCounts();

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('posts')
      .select('*, author:profiles!posts_author_id_fkey(display_name), block:blocks(id, name)')
      .eq('id', id)
      .maybeSingle();
    if (!data) {
      setMissing(true);
      return;
    }
    setPost(data as unknown as PostDetail);
    const { data: rs } = await supabase
      .from('responses')
      .select('*, responder:profiles!responses_responder_id_fkey(display_name, area_name)')
      .eq('post_id', id)
      .order('created_at');
    const list = (rs as unknown as Response[]) ?? [];
    setResponses(list);
    if (list.length) {
      const { data: ps } = await supabase
        .from('pro_profiles')
        .select('user_id, trade, rating_avg, rating_count')
        .in('user_id', list.map((r) => r.responder_id));
      setPros(Object.fromEntries(((ps as ProSummary[] | null) ?? []).map((p) => [p.user_id, p])));
    }
    // Seeing the post clears its alerts (chat messages are cleared in the chat).
    await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('post_id', id)
      .neq('kind', 'message')
      .is('read_at', null);
    refreshCounts();
  }, [id, refreshCounts]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const badges = useTrustBadges([post?.author_id, ...responses.map((r) => r.responder_id)]);

  if (missing) return <Empty icon="eye-off-outline" title="Not available" body="This post was removed or isn't shared with you." />;
  if (!post) return <Loading />;

  const mine = post.author_id === userId;
  const myResponse = responses.find((r) => r.responder_id === userId);
  const where =
    post.audience === 'block'
      ? post.block?.name
      : describeDistance(distanceKm({ lat: profile?.approx_lat ?? null, lng: profile?.approx_lng ?? null }, { lat: post.approx_lat, lng: post.approx_lng }), post.area_name);

  async function respond() {
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('respond_to_post', { target_post: post!.id, note: note.trim() || null });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else router.push({ pathname: '/chat/[id]', params: { id: data as string } });
  }

  function choose(r: Response) {
    const who = r.responder?.display_name ?? 'this neebo';
    confirm(
      post!.kind === 'give' ? `Give it to ${who}?` : `Go with ${who}?`,
      'Others will see that this post has been matched.',
      async () => {
        const { error: err } = await supabase.rpc('choose_response', { target_response: r.id });
        if (err) setError(friendlyError(err));
        else load();
      },
    );
  }

  function close() {
    confirm('Close this post?', 'It will be hidden from the feed.', async () => {
      const { error: err } = await supabase.from('posts').update({ status: 'closed' }).eq('id', post!.id);
      if (err) setError(friendlyError(err));
      else router.back();
    });
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: post.kind === 'ask' ? 'Ask' : 'Give' }} />

      <View style={styles.tags}>
        <Tag icon={post.kind === 'ask' ? 'hand-left-outline' : 'gift-outline'} label={post.kind === 'ask' ? 'Ask' : 'Give · free'} tone={post.kind === 'ask' ? 'sage' : 'apricot'} />
        <Tag label={categoryLabel(post.kind, post.category)} />
        {post.trade ? <Tag icon="construct-outline" label={post.trade} /> : null}
        {isPendingDrop(post.visible_from) ? <Tag icon="time-outline" label="Drops at Neebo Hour, 7pm" tone="navy" /> : post.neebo_hour ? <Tag icon="sparkles-outline" label="Neebo Hour" tone="apricot" /> : null}
        {post.status === 'matched' ? <Tag icon="checkmark-circle-outline" label="Matched" tone="navy" /> : null}
        {post.status === 'closed' ? <Tag icon="close-circle-outline" label="Closed" tone="navy" /> : null}
      </View>

      {post.hidden_at ? (
        <Card tone="sage">
          <T variant="heading">{mine ? 'The Neebo team removed this post' : 'Hidden by the Neebo team'}</T>
          <T>
            {mine ? 'Only you can see it now' : 'Only its author and the Neebo team can see it'}
            {post.hidden_reason ? `. Reason: ${post.hidden_reason}` : ''}.
          </T>
          {mine ? <Button title="Talk to the Neebo team" variant="secondary" onPress={() => router.push('/support')} /> : null}
        </Card>
      ) : null}
      <T variant="title">{post.title}</T>
      <T variant="label">{[mine ? 'You' : (post.author?.display_name ?? 'A neebo'), where, timeAgo(post.created_at)].filter(Boolean).join(' · ')}</T>
      {!mine ? <TrustBadges badges={badges[post.author_id]} /> : null}
      {post.photo_url ? <Image source={post.photo_url} style={styles.photo} contentFit="cover" accessibilityLabel={post.title} /> : null}
      {post.body ? <T>{post.body}</T> : null}
      {post.kind === 'ask' && post.category === 'bill' && (mine || myResponse?.status === 'chosen') ? (
        <BillCard postId={post.id} canPay={!mine && myResponse?.status === 'chosen'} authorName={post.author?.display_name ?? 'them'} />
      ) : null}

      {mine ? (
        <View style={{ gap: space.md }}>
          <T variant="heading">
            {responses.length === 0 ? 'No responses yet' : `${responses.length} ${responses.length === 1 ? 'neebo' : 'neebos'} responded`}
          </T>
          {responses.length === 0 ? <T style={{ color: colors.textMuted }}>We’ll let you know when someone responds.</T> : null}
          {responses.map((r) => (
            <Card key={r.id} tone={r.status === 'chosen' ? 'sage' : 'white'}>
              <View style={styles.rowBetween}>
                <T variant="heading">{r.responder?.display_name ?? 'A neebo'}</T>
                {r.status === 'chosen' ? <Tag icon="checkmark" label="Chosen" tone="navy" /> : null}
              </View>
              {pros[r.responder_id] ? <ProBadge userId={r.responder_id} pro={pros[r.responder_id]} /> : null}
              <TrustBadges badges={badges[r.responder_id]} />
              {r.message ? <T style={{ color: colors.textMuted }}>{r.message}</T> : null}
              <T variant="label">{[r.responder?.area_name, timeAgo(r.created_at)].filter(Boolean).join(' · ')}</T>
              <View style={styles.row}>
                {r.conversation_id ? (
                  <Button title="Chat" icon="chatbubble-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: r.conversation_id! } })} />
                ) : null}
                {post.status === 'open' ? (
                  <Button title={post.kind === 'give' ? 'Give to them' : 'Go with them'} style={{ flex: 1 }} onPress={() => choose(r)} />
                ) : null}
              </View>
            </Card>
          ))}
          {post.kind === 'ask'
            ? responses
                .filter((r) => r.status === 'chosen' && pros[r.responder_id])
                .map((r) => <RatePro key={r.id} responseId={r.id} name={r.responder?.display_name ?? 'your pro'} />)
            : null}
          {post.status !== 'closed' ? <Button title="Close post" variant="quiet" onPress={close} /> : null}
        </View>
      ) : myResponse ? (
        <View style={{ gap: space.md }}>
          <Card tone="sage">
            <T variant="heading">{myResponse.status === 'chosen' ? (post.kind === 'give' ? "It's yours!" : 'They chose you!') : 'You responded'}</T>
            <T>
              {myResponse.status === 'chosen'
                ? 'Agree where and when to meet in the chat.'
                : myResponse.status === 'declined'
                  ? 'They went with someone else this time. Thanks for showing up!'
                  : "We'll let you know when they reply."}
            </T>
          </Card>
          {myResponse.conversation_id ? (
            <Button title="Open chat" icon="chatbubble-outline" onPress={() => router.push({ pathname: '/chat/[id]', params: { id: myResponse.conversation_id! } })} />
          ) : null}
        </View>
      ) : post.status === 'open' ? (
        <View style={{ gap: space.md }}>
          <Field
            label="Add a note (optional)"
            placeholder={post.kind === 'ask' ? 'e.g. My cousin is an electrician in Yaba' : "e.g. I'm 5 minutes away, can pick up today"}
            value={note}
            onChangeText={setNote}
            maxLength={500}
          />
          <Button title={post.kind === 'ask' ? 'I can help' : "I'd like this"} onPress={respond} loading={busy} />
        </View>
      ) : (
        <Card tone="sage">
          <T>This one has been matched. Keep an eye on your feed for the next one.</T>
        </Card>
      )}

      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}

      {post.audience === 'nearby' && post.status === 'open' && !post.hidden_at && !isPendingDrop(post.visible_from) ? (
        <Button
          title={post.kind === 'ask' ? 'Share to find help faster' : 'Share to WhatsApp status'}
          icon="share-social-outline"
          variant="secondary"
          onPress={() => router.push({ pathname: '/share', params: { type: 'post', id: post.id } })}
        />
      ) : null}

      <SafetyNote>Chat in the app, meet somewhere public, and never pay before you see it.</SafetyNote>
      {!mine ? (
        <Button title="Report this post" icon="flag-outline" variant="quiet" onPress={() => router.push({ pathname: '/report', params: { postId: post.id, userId: post.author_id } })} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  photo: { width: '100%', aspectRatio: 1, borderRadius: radius.lg, backgroundColor: colors.sage },
  row: { flexDirection: 'row', gap: space.sm },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
