// Poll and plan cards shown inside a Block chat.
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { T } from '@/components/ui';
import { colors, radius, space } from '@/theme';

export type Poll = { id: string; question: string; options: string[]; closes_at: string | null; created_by: string };
export type PollTally = Record<number, number>;

export type Rsvp = { user_id: string; status: 'going' | 'maybe' | 'not_going'; profiles: { display_name: string | null } | null };
export type Plan = {
  id: string;
  title: string;
  details: string | null;
  place: string | null;
  starts_at: string;
  created_by: string;
  plan_rsvps: Rsvp[];
};

export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Africa/Lagos',
  });
}

export function PollCard({
  poll,
  tally,
  myVote,
  onVote,
}: {
  poll: Poll;
  tally: PollTally;
  myVote: number | null;
  onVote: (option: number) => void;
}) {
  const total = Object.values(tally).reduce((a, b) => a + b, 0);
  const closed = !!poll.closes_at && new Date(poll.closes_at) <= new Date();
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Ionicons name="stats-chart-outline" size={18} color={colors.navy} />
        <T variant="label" style={{ color: colors.navy }}>
          Poll
        </T>
      </View>
      <T variant="heading" style={{ fontSize: 17 }}>
        {poll.question}
      </T>
      {poll.options.map((option, i) => {
        const votes = tally[i] ?? 0;
        const pct = total ? Math.round((votes / total) * 100) : 0;
        const mine = myVote === i;
        return (
          <Pressable
            key={i}
            accessibilityRole="radio"
            accessibilityState={{ checked: mine, disabled: closed }}
            accessibilityLabel={`${option}, ${votes} ${votes === 1 ? 'vote' : 'votes'}`}
            disabled={closed}
            onPress={() => onVote(i)}
            style={[styles.option, mine && { borderColor: colors.primary }]}>
            {/* The bar shows the share; the numbers say it in words too. */}
            {myVote !== null ? <View style={[styles.bar, { width: `${pct}%` }]} /> : null}
            <View style={styles.optionContent}>
              {mine ? <Ionicons name="checkmark-circle" size={18} color={colors.primary} /> : null}
              <T style={{ flex: 1 }}>{option}</T>
              {myVote !== null ? <T variant="label">{pct}%</T> : null}
            </View>
          </Pressable>
        );
      })}
      <T variant="label">
        {total} {total === 1 ? 'vote' : 'votes'}
        {myVote === null && !closed ? ' · Vote to see results' : ''}
        {closed ? ' · Closed' : ''} · Votes are private
      </T>
    </View>
  );
}

const RSVP_LABELS = { going: 'Going', maybe: 'Maybe', not_going: 'Can’t make it' } as const;

export function PlanCard({ plan, myId, onRsvp }: { plan: Plan; myId: string; onRsvp: (status: Rsvp['status']) => void }) {
  const going = plan.plan_rsvps.filter((r) => r.status === 'going');
  const maybe = plan.plan_rsvps.filter((r) => r.status === 'maybe').length;
  const mine = plan.plan_rsvps.find((r) => r.user_id === myId)?.status ?? null;
  const past = new Date(plan.starts_at) < new Date();
  const names = going.slice(0, 3).map((r) => (r.user_id === myId ? 'You' : (r.profiles?.display_name ?? 'A neebo')));
  const others = going.length - names.length;

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Ionicons name="calendar-outline" size={18} color={colors.navy} />
        <T variant="label" style={{ color: colors.navy }}>
          Plan{past ? ' · Happened' : ''}
        </T>
      </View>
      <T variant="heading" style={{ fontSize: 17 }}>
        {plan.title}
      </T>
      <View style={styles.row}>
        <Ionicons name="time-outline" size={16} color={colors.textMuted} />
        <T variant="label">{formatWhen(plan.starts_at)}</T>
      </View>
      {plan.place ? (
        <View style={styles.row}>
          <Ionicons name="location-outline" size={16} color={colors.textMuted} />
          <T variant="label">{plan.place}</T>
        </View>
      ) : null}
      {plan.details ? <T>{plan.details}</T> : null}
      <T variant="label" style={{ color: colors.text }}>
        {going.length === 0
          ? 'Nobody’s said they’re going yet.'
          : `${names.join(', ')}${others > 0 ? ` and ${others} more` : ''} ${going.length === 1 && names[0] !== 'You' ? 'is' : 'are'} going`}
        {maybe ? ` · ${maybe} maybe` : ''}
      </T>
      {!past ? (
        <View style={styles.rsvpRow}>
          {(Object.keys(RSVP_LABELS) as Rsvp['status'][]).map((s) => (
            <Pressable
              key={s}
              accessibilityRole="radio"
              accessibilityState={{ checked: mine === s }}
              onPress={() => onRsvp(s)}
              style={[styles.rsvp, mine === s && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
              <T variant="label" style={{ color: mine === s ? colors.onPrimary : colors.navy }}>
                {mine === s ? '✓ ' : ''}
                {RSVP_LABELS[s]}
              </T>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    gap: space.sm,
    width: '100%',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  option: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    minHeight: 44,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.sage },
  optionContent: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md },
  rsvpRow: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  rsvp: {
    paddingHorizontal: space.md,
    minHeight: 36,
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
});
