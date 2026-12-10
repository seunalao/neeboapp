import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuth } from './auth';
import { supabase } from './supabase';
import type { FeedPost, PostKind } from './types';

/** Posts the signed-in person may see: their Blocks, private asks, and anything nearby. */
export function useFeed(opts: { kind?: PostKind | null; blockId?: string | null; radiusKm?: number } = {}) {
  const { profile } = useAuth();
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { kind = null, blockId = null, radiusKm = 10 } = opts;
  const lat = profile?.approx_lat ?? null;
  const lng = profile?.approx_lng ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase.rpc('feed', {
      my_lat: lat,
      my_lng: lng,
      radius_km: radiusKm,
      only_kind: kind,
      only_block: blockId,
    });
    setLoading(false);
    if (err) setError(err.message);
    else {
      setError(null);
      setPosts((data as FeedPost[]) ?? []);
    }
  }, [lat, lng, radiusKm, kind, blockId]);

  // Refresh whenever the screen comes back into view (e.g. after posting).
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { posts, loading, error, reload: load };
}
