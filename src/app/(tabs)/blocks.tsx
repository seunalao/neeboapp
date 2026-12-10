import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Empty, Screen, T, Tag } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useMyBlocks } from '@/lib/my-blocks';
import { BLOCK_KINDS } from '@/lib/options';
import { friendlyError, supabase } from '@/lib/supabase';
import type { Block } from '@/lib/types';
import { colors, space } from '@/theme';

const kindLabel = (k: string) => BLOCK_KINDS.find((b) => b.value === k)?.label ?? k;

export default function Blocks() {
  const { profile } = useAuth();
  const { blocks, loading, reload } = useMyBlocks();
  const [nearby, setNearby] = useState<Block[]>([]);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);

  const area = profile?.area_name?.trim();
  const loadNearby = useCallback(async () => {
    if (!area) return;
    const { data } = await supabase.from('blocks').select('*').eq('is_public', true).ilike('area_name', `%${area}%`).limit(20);
    setNearby((data as Block[]) ?? []);
  }, [area]);

  useFocusEffect(
    useCallback(() => {
      loadNearby();
      supabase.rpc('block_unread_counts').then(({ data }) => {
        const rows = (data ?? []) as { block_id: string; unread: number }[];
        setUnread(Object.fromEntries(rows.map((r) => [r.block_id, Number(r.unread)])));
      });
    }, [loadNearby]),
  );

  const mineIds = new Set(blocks.map((b) => b.id));
  const discover = nearby.filter((b) => !mineIds.has(b.id));

  async function join(id: string) {
    setError(null);
    const { error: err } = await supabase.rpc('join_block', { target_block: id });
    if (err) setError(friendlyError(err));
    else {
      await reload();
      router.push({ pathname: '/block/[id]', params: { id } });
    }
  }

  return (
    <Screen>
      <T variant="title">Blocks</T>
      <T style={{ color: colors.textMuted }}>A Block is a group of neebos: your estate, campus hall, association, squad or workplace.</T>

      <View style={styles.row}>
        <Button title="Start a Block" icon="add" style={{ flex: 1 }} onPress={() => router.push('/block/new')} />
        <Button title="Join with code" icon="key-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/block/join')} />
      </View>
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}

      <T variant="heading">Your Blocks {blocks.length ? `(${blocks.length}/5)` : ''}</T>
      {!loading && blocks.length === 0 ? (
        <Empty icon="people-outline" title="No Blocks yet" body="Join your estate or campus Block, or start one and invite your neighbours." />
      ) : null}
      {blocks.map((b) => (
        <Card key={b.id} onPress={() => router.push({ pathname: '/block/[id]', params: { id: b.id } })}>
          <T variant="heading">{b.name}</T>
          <View style={styles.tags}>
            {unread[b.id] ? <Tag icon="chatbubble" label={`${unread[b.id] > 99 ? '99+' : unread[b.id]} new in chat`} tone="apricot" /> : null}
            <Tag label={kindLabel(b.kind)} />
            {b.area_name ? <Tag icon="location-outline" label={b.area_name} /> : null}
            {b.role === 'admin' ? <Tag icon="star-outline" label="Admin" tone="apricot" /> : null}
            {!b.is_public ? <Tag icon="lock-closed-outline" label="Invite only" tone="navy" /> : null}
          </View>
        </Card>
      ))}

      {discover.length > 0 ? (
        <>
          <T variant="heading">Blocks in {area}</T>
          {discover.map((b) => (
            <Card key={b.id} tone="sage">
              <T variant="heading">{b.name}</T>
              {b.description ? <T numberOfLines={2}>{b.description}</T> : null}
              <View style={styles.tags}>
                <Tag label={kindLabel(b.kind)} tone="apricot" />
              </View>
              <Button title="Join" variant="secondary" onPress={() => join(b.id)} />
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.md },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
});
