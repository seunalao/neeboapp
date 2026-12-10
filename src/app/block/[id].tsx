import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';

import { PostCard } from '@/components/post-card';
import { Button, Card, Empty, Loading, Screen, T, Tag } from '@/components/ui';
import { useUserId } from '@/lib/auth';
import { BLOCK_KINDS } from '@/lib/options';
import { friendlyError, supabase } from '@/lib/supabase';
import type { Block } from '@/lib/types';
import { useFeed } from '@/lib/use-feed';
import { colors, space } from '@/theme';

export default function BlockScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useUserId();
  const [block, setBlock] = useState<Block | null>(null);
  const [memberCount, setMemberCount] = useState(0);
  const [isMember, setIsMember] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaders, setLeaders] = useState<{ user_id: string; display_name: string | null; points: number; current_streak: number }[]>([]);
  const { posts } = useFeed({ blockId: id });

  const load = useCallback(async () => {
    const { data } = await supabase.from('blocks').select('*').eq('id', id).maybeSingle();
    if (!data) {
      setMissing(true);
      return;
    }
    setBlock(data as Block);
    const { data: members, count } = await supabase.from('block_members').select('user_id', { count: 'exact' }).eq('block_id', id);
    setMemberCount(count ?? 0);
    setIsMember(((members ?? []) as { user_id: string }[]).some((m) => m.user_id === userId));
    const { data: board } = await supabase.rpc('block_leaderboard', { target_block: id });
    setLeaders((board as typeof leaders) ?? []);
  }, [id, userId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (missing) return <Empty icon="lock-closed-outline" title="Block not found" body="It may be invite-only. Ask a member for the code." />;
  if (!block) return <Loading />;

  async function join() {
    const { error: err } = await supabase.rpc('join_block', { target_block: id });
    if (err) setError(friendlyError(err));
    else load();
  }

  async function leave() {
    const { error: err } = await supabase.from('block_members').delete().eq('block_id', id).eq('user_id', userId);
    if (err) setError(friendlyError(err));
    else router.back();
  }

  function invite() {
    Share.share({
      message: `Join ${block!.name} on Neebo, so we can help each other out. Invite code: ${block!.invite_code}`,
    });
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: block.name }} />
      <View style={{ gap: space.sm }}>
        <T variant="title">{block.name}</T>
        <View style={styles.tags}>
          <Tag label={BLOCK_KINDS.find((k) => k.value === block.kind)?.label ?? block.kind} />
          {block.area_name ? <Tag icon="location-outline" label={block.area_name} /> : null}
          {isMember ? <Tag icon="people-outline" label={`${memberCount} ${memberCount === 1 ? 'neebo' : 'neebos'}`} /> : null}
        </View>
        {block.description ? <T style={{ color: colors.textMuted }}>{block.description}</T> : null}
      </View>

      {isMember ? (
        <>
          <Card tone="sage">
            <T variant="label" style={{ color: colors.navy }}>
              Invite code
            </T>
            <T variant="title" style={{ letterSpacing: 4 }}>
              {block.invite_code}
            </T>
            <View style={styles.row}>
              <Button title="Invite" icon="share-social-outline" variant="secondary" style={{ flex: 1 }} onPress={invite} />
              <Button
                title="Status card"
                icon="image-outline"
                variant="secondary"
                style={{ flex: 1 }}
                onPress={() => router.push({ pathname: '/share', params: { type: 'block', id } })}
              />
            </View>
          </Card>
          <Button title="Block chat, polls and plans" icon="chatbubbles-outline" onPress={() => router.push({ pathname: '/talk/[id]', params: { id } })} />
          <View style={styles.row}>
            <Button title="Ask this Block" icon="hand-left-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/compose', params: { kind: 'ask', blockId: id } })} />
            <Button title="Give" icon="gift-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/compose', params: { kind: 'give', blockId: id } })} />
          </View>
        </>
      ) : (
        <Button title="Join this Block" onPress={join} />
      )}
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}

      {isMember ? (
        <>
          {leaders.length > 0 ? (
            <Card>
              <T variant="heading">Top neebos this month</T>
              {leaders.map((l, i) => (
                <View key={l.user_id} style={styles.leaderRow}>
                  <T variant="heading" style={{ width: 28, fontSize: 17 }}>
                    {i + 1}.
                  </T>
                  <T style={{ flex: 1 }}>
                    {l.display_name ?? 'A neebo'}
                    {l.user_id === userId ? ' (you)' : ''}
                  </T>
                  <T variant="label">{l.points} pts</T>
                </View>
              ))}
            </Card>
          ) : null}

          <T variant="heading">In this Block</T>
          {posts.length === 0 ? <T style={{ color: colors.textMuted }}>Nothing here yet. Start things off with an ask or a give.</T> : null}
          {posts.map((p) => (
            <PostCard key={p.id} post={p} />
          ))}
          <Button title="Leave Block" variant="quiet" onPress={leave} />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  row: { flexDirection: 'row', gap: space.md },
  leaderRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 32 },
});
