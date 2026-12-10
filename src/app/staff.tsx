// Neebo team tools: reports to review, the support inbox, and pro associations to confirm.
// Everything here is enforced in the database (staff-only functions); this screen just calls them.
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Button, Card, Chip, Empty, Field, Screen, T, Tag } from '@/components/ui';
import { timeAgo } from '@/lib/location';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors, space } from '@/theme';

type Section = 'reports' | 'support' | 'associations';

type Report = {
  id: string;
  reason: string;
  details: string | null;
  created_at: string;
  reporter_name: string | null;
  reported_user_id: string | null;
  reported_name: string | null;
  reported_suspended_until: string | null;
  post_id: string | null;
  post_title: string | null;
  post_body: string | null;
  post_hidden: boolean;
  conversation_id: string | null;
  earlier_reports: number;
};

type Thread = { user_id: string; display_name: string | null; status: string; last_message_at: string; last_body: string | null; unread: boolean };
type PendingAssociation = { user_id: string; display_name: string | null; business_name: string | null; trade: string; association: string };

const REASONS: Record<string, string> = {
  asked_for_cash: 'Asked for cash',
  scam: 'Scam',
  harassment: 'Harassment',
  unsafe: 'Unsafe',
  spam: 'Spam',
  other: 'Other',
};

function confirm(title: string, message: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onYes();
    return;
  }
  Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Yes', onPress: onYes }]);
}

export default function Staff() {
  const [section, setSection] = useState<Section>('reports');
  const [reports, setReports] = useState<Report[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [pending, setPending] = useState<PendingAssociation[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [r, t, a] = await Promise.all([supabase.rpc('staff_reports'), supabase.rpc('support_inbox'), supabase.rpc('pending_associations')]);
    const err = r.error ?? t.error ?? a.error;
    setError(err ? friendlyError(err) : null);
    setReports((r.data as Report[]) ?? []);
    setThreads((t.data as Thread[]) ?? []);
    setPending((a.data as PendingAssociation[]) ?? []);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  function resolve(r: Report, hidePost: boolean, suspendDays: number) {
    const what = [
      hidePost ? 'hide the post' : null,
      suspendDays ? `put ${r.reported_name ?? 'them'} on hold for ${suspendDays} days` : null,
    ].filter(Boolean);
    confirm(what.length ? `Confirm: ${what.join(' and ')}?` : 'Dismiss this report?', 'This is logged with your name.', async () => {
      const { error: err } = await supabase.rpc('resolve_report', {
        target_report: r.id,
        hide_post: hidePost,
        suspend_days: suspendDays,
        note: notes[r.id]?.trim() || null,
      });
      if (err) setError(friendlyError(err));
      else load();
    });
  }

  async function confirmAssociation(p: PendingAssociation, ok: boolean) {
    const { error: err } = await supabase.rpc('confirm_association', { target_user: p.user_id, confirmed: ok });
    if (err) setError(friendlyError(err));
    else load();
  }

  const unread = threads.filter((t) => t.unread).length;

  return (
    <Screen edges={[]}>
      <View style={styles.tabs}>
        <Chip label={`Reports (${reports.length})`} selected={section === 'reports'} onPress={() => setSection('reports')} />
        <Chip label={unread ? `Support (${unread} new)` : 'Support'} selected={section === 'support'} onPress={() => setSection('support')} />
        <Chip label={`Associations (${pending.length})`} selected={section === 'associations'} onPress={() => setSection('associations')} />
      </View>
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}

      {section === 'reports' ? (
        reports.length === 0 ? (
          <Empty icon="checkmark-done-outline" title="No open reports" body="New reports from neebos show up here, oldest first." />
        ) : (
          reports.map((r) => (
            <Card key={r.id}>
              <View style={styles.tagRow}>
                <Tag icon="flag-outline" label={REASONS[r.reason] ?? r.reason} tone="apricot" />
                {r.earlier_reports > 0 ? <Tag label={`${r.earlier_reports} earlier ${r.earlier_reports === 1 ? 'report' : 'reports'}`} tone="navy" /> : null}
                {r.post_hidden ? <Tag label="Post hidden" /> : null}
                {r.reported_suspended_until && new Date(r.reported_suspended_until) > new Date() ? <Tag label="On hold" /> : null}
              </View>
              <T variant="heading">About {r.reported_name ?? 'someone'}</T>
              {r.post_title ? (
                <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/post/[id]', params: { id: r.post_id! } })}>
                  <T style={{ color: colors.tealText }}>Post: {r.post_title} ›</T>
                </Pressable>
              ) : null}
              {r.post_body ? <T style={{ color: colors.textMuted }} numberOfLines={3}>{r.post_body}</T> : null}
              {r.details ? <T>“{r.details}”</T> : null}
              <T variant="label">
                Reported by {r.reporter_name ?? 'a neebo'} · {timeAgo(r.created_at)}
              </T>
              <Field
                label="Note (shown to the person if you act)"
                value={notes[r.id] ?? ''}
                onChangeText={(v) => setNotes((n) => ({ ...n, [r.id]: v }))}
                maxLength={300}
                placeholder="e.g. Asking for cash on a free item"
              />
              <View style={styles.actions}>
                {r.post_id && !r.post_hidden ? <Button title="Hide post" variant="secondary" style={styles.action} onPress={() => resolve(r, true, 0)} /> : null}
                {r.post_id && !r.post_hidden ? (
                  <Button title="Hide + hold 7 days" variant="danger" style={styles.action} onPress={() => resolve(r, true, 7)} />
                ) : r.reported_user_id ? (
                  <Button title="Hold 7 days" variant="danger" style={styles.action} onPress={() => resolve(r, false, 7)} />
                ) : null}
                <Button title="Dismiss" variant="quiet" style={styles.action} onPress={() => resolve(r, false, 0)} />
              </View>
            </Card>
          ))
        )
      ) : null}

      {section === 'support'
        ? threads.length === 0
          ? <Empty icon="chatbubbles-outline" title="No support chats yet" body="When neebos message the Neebo team, their chats show here." />
          : threads.map((t) => (
              <Card key={t.user_id} onPress={() => router.push({ pathname: '/support', params: { user: t.user_id, name: t.display_name ?? 'Neebo user' } })}>
                <View style={styles.threadRow}>
                  {t.unread ? <View style={styles.dot} accessibilityLabel="Unread" /> : null}
                  <T variant="heading" style={{ flex: 1 }}>
                    {t.display_name ?? 'Neebo user'}
                  </T>
                  {t.status === 'resolved' ? <Tag label="Resolved" /> : null}
                </View>
                {t.last_body ? <T numberOfLines={2} style={{ color: colors.textMuted }}>{t.last_body}</T> : null}
                <T variant="label">{timeAgo(t.last_message_at)}</T>
              </Card>
            ))
        : null}

      {section === 'associations'
        ? pending.length === 0
          ? <Empty icon="ribbon-outline" title="Nothing to confirm" body="Pros who add an association show up here until you confirm it." />
          : pending.map((p) => (
              <Card key={p.user_id}>
                <T variant="heading">{p.business_name || p.display_name || 'A neebo'}</T>
                <T variant="label">{[p.trade, p.business_name ? p.display_name : null].filter(Boolean).join(' · ')}</T>
                <View style={styles.threadRow}>
                  <Ionicons name="ribbon-outline" size={18} color={colors.navy} />
                  <T style={{ flex: 1 }}>{p.association}</T>
                </View>
                <T variant="label">Check their membership card or call the association before confirming.</T>
                <View style={styles.actions}>
                  <Button title="Confirm" style={styles.action} onPress={() => confirmAssociation(p, true)} />
                  <Button title="View profile" variant="quiet" style={styles.action} onPress={() => router.push({ pathname: '/pro/[id]', params: { id: p.user_id } })} />
                </View>
              </Card>
            ))
        : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  action: { flexGrow: 1 },
  threadRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
});
