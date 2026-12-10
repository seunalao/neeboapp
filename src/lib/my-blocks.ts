import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuth } from './auth';
import { supabase } from './supabase';
import type { Block } from './types';

export type MyBlock = Block & { role: 'admin' | 'member' };

export function useMyBlocks() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [blocks, setBlocks] = useState<MyBlock[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    const { data } = await supabase
      .from('block_members')
      .select('role, blocks(*)')
      .eq('user_id', userId)
      .order('joined_at', { ascending: false });
    setLoading(false);
    const rows = (data ?? []) as unknown as { role: 'admin' | 'member'; blocks: Block | null }[];
    setBlocks(rows.filter((r) => r.blocks).map((r) => ({ ...(r.blocks as Block), role: r.role })));
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { blocks, loading, reload: load };
}

export type Neebo = { id: string; display_name: string | null; area_name: string | null };

/** People who share at least one Block with me: the people I can ask privately. */
export async function fetchMyNeebos(userId: string): Promise<Neebo[]> {
  const { data } = await supabase
    .from('block_members')
    .select('user_id, profiles(id, display_name, area_name)')
    .neq('user_id', userId)
    .limit(200);
  const seen = new Map<string, Neebo>();
  for (const row of (data ?? []) as unknown as { profiles: Neebo | null }[]) {
    if (row.profiles) seen.set(row.profiles.id, row.profiles);
  }
  return [...seen.values()].sort((a, b) => (a.display_name ?? '').localeCompare(b.display_name ?? ''));
}
