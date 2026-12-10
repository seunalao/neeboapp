// In-app notification state: unread counts for the Activity bell and the Chats tab,
// kept live with Supabase Realtime, plus push registration and tap handling.
import { router, type Href } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from './auth';
import { onNotificationOpened, registerForPush, setAppBadge } from './push';
import { supabase } from './supabase';

type Counts = { activity: number; chats: number };
type NotificationsState = Counts & { refresh: () => Promise<void> };

const NotificationsContext = createContext<NotificationsState>({ activity: 0, chats: 0, refresh: async () => {} });

/** Mark notifications read. Pass a filter column and value, e.g. ('conversation_id', id). */
export async function markRead(column: 'id' | 'conversation_id' | 'post_id' | 'kind', value: string) {
  await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq(column, value).is('read_at', null);
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { session, profile } = useAuth();
  const userId = session?.user.id;
  const active = Boolean(userId && profile?.onboarded);
  const [counts, setCounts] = useState<Counts>({ activity: 0, chats: 0 });

  const refresh = useCallback(async () => {
    if (!userId) return;
    const [activity, chats] = await Promise.all([
      supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', userId).is('read_at', null).neq('kind', 'message'),
      supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', userId).is('read_at', null).eq('kind', 'message'),
    ]);
    const next = { activity: activity.count ?? 0, chats: chats.count ?? 0 };
    setCounts(next);
    setAppBadge(next.activity + next.chats);
  }, [userId]);

  // Live counts.
  useEffect(() => {
    if (!active || !userId) return;
    // refresh() only sets state after its queries resolve, so this doesn't cause a cascading render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => refresh())
      // Load again once listening, so nothing that arrived in between is missed.
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') refresh();
      });
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => {
      supabase.removeChannel(channel);
      appState.remove();
    };
  }, [active, userId, refresh]);

  // Register this device whenever push is switched on.
  useEffect(() => {
    if (active && profile?.notify_push) registerForPush();
  }, [active, profile?.notify_push]);

  // Open the right screen when a notification is tapped.
  useEffect(() => {
    if (!active) return;
    return onNotificationOpened((data) => {
      if (data.notificationId) markRead('id', data.notificationId).then(refresh);
      if (data.url) router.push(data.url as Href);
    });
  }, [active, refresh]);

  return <NotificationsContext.Provider value={{ ...counts, refresh }}>{children}</NotificationsContext.Provider>;
}

export function useNotificationCounts() {
  return useContext(NotificationsContext);
}
