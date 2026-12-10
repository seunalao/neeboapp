import { useEffect, useState } from 'react';

import type { IconName } from '@/components/ui';
import { supabase } from './supabase';

/** Badges are worked out in the database (trust_badges) from things people can't edit. */
export const BADGES: Record<string, { label: string; icon: IconName; how: string }> = {
  id_checked: { label: 'ID checked', icon: 'shield-checkmark', how: 'Confirmed their identity with the Neebo team.' },
  super_neebo: { label: 'Super neebo', icon: 'medal-outline', how: 'Chosen to help 20 or more times.' },
  helpful_neebo: { label: 'Helpful neebo', icon: 'hand-right-outline', how: 'Chosen to help 5 or more times.' },
  streak_30: { label: '30-day streak', icon: 'flame', how: 'Kept a 30-day streak.' },
  streak_7: { label: '7-day streak', icon: 'flame-outline', how: 'Kept a 7-day streak.' },
  top_rated: { label: 'Top rated pro', icon: 'star', how: 'Rated 4.5 or more from at least 5 jobs.' },
  association: { label: 'Association confirmed', icon: 'ribbon-outline', how: 'Membership checked by the Neebo team.' },
  long_time: { label: 'Neebo for 6+ months', icon: 'time-outline', how: 'On Neebo for more than six months.' },
};

/** The ones shown on Me as goals, in order. */
export const BADGE_GOALS = ['helpful_neebo', 'super_neebo', 'streak_7', 'streak_30', 'top_rated', 'association', 'long_time', 'id_checked'];

/** Badges for a set of people, keyed by user id. */
export function useTrustBadges(userIds: (string | null | undefined)[]): Record<string, string[]> {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))].sort();
  const key = ids.join(',');
  const [badges, setBadges] = useState<Record<string, string[]>>({});
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    supabase.rpc('trust_badges_for', { targets: key.split(',') }).then(({ data }) => {
      if (cancelled || !data) return;
      const rows = data as { user_id: string; badges: string[] | null }[];
      setBadges(Object.fromEntries(rows.map((r) => [r.user_id, r.badges ?? []])));
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return badges;
}
