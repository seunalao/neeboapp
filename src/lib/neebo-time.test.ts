// Run with: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dropLabel, isPendingDrop, lagosDay, neeboHourState, streakStatus } from './neebo-time.ts';

// Times are written in Lagos time (+01:00).
const at = (iso: string) => new Date(iso);

test('Lagos day rolls over at midnight Lagos, not UTC', () => {
  assert.equal(lagosDay(at('2026-12-10T23:30:00+00:00')), '2026-12-11');
  assert.equal(lagosDay(at('2026-12-10T22:59:00+00:00')), '2026-12-10');
});

test('streak is alive today and yesterday, gone after a missed day', () => {
  const now = at('2026-12-10T10:00:00+01:00');
  assert.deepEqual(streakStatus({ current_streak: 4, last_active_day: '2026-12-10' }, now), { days: 4, doneToday: true });
  assert.deepEqual(streakStatus({ current_streak: 4, last_active_day: '2026-12-09' }, now), { days: 4, doneToday: false });
  assert.deepEqual(streakStatus({ current_streak: 4, last_active_day: '2026-12-08' }, now), { days: 0, doneToday: false });
  assert.deepEqual(streakStatus(null, now), { days: 0, doneToday: false });
});

test('streak crosses month ends', () => {
  assert.equal(streakStatus({ current_streak: 9, last_active_day: '2026-11-30' }, at('2026-12-01T08:00:00+01:00')).days, 9);
});

test('Neebo Hour is 7 to 8pm Lagos', () => {
  assert.deepEqual(neeboHourState(at('2026-12-10T19:15:00+01:00')), { live: true, minutesLeft: 45 });
  const before = neeboHourState(at('2026-12-10T09:00:00+01:00'));
  assert.equal(before.live, false);
  if (!before.live) {
    assert.equal(before.isToday, true);
    assert.equal(before.startsAt.toISOString(), '2026-12-10T18:00:00.000Z');
  }
  const after = neeboHourState(at('2026-12-10T20:00:00+01:00'));
  if (!after.live) {
    assert.equal(after.isToday, false);
    assert.equal(after.startsAt.toISOString(), '2026-12-11T18:00:00.000Z');
  }
});

test('drop labels', () => {
  assert.equal(dropLabel(at('2026-12-10T12:00:00+01:00')), 'tonight at 7pm');
  assert.equal(dropLabel(at('2026-12-10T19:30:00+01:00')), 'right now: it’s Neebo Hour');
  assert.equal(dropLabel(at('2026-12-10T22:00:00+01:00')), 'tomorrow at 7pm');
});

test('pending drops', () => {
  const now = at('2026-12-10T12:00:00+01:00');
  assert.equal(isPendingDrop('2026-12-10T19:00:00+01:00', now), true);
  assert.equal(isPendingDrop('2026-12-10T11:00:00+01:00', now), false);
  assert.equal(isPendingDrop(null, now), false);
});

test('plan times', async () => {
  const { parseTime } = await import('./neebo-time.ts');
  assert.equal(parseTime('4:30pm'), '16:30');
  assert.equal(parseTime('4 PM'), '16:00');
  assert.equal(parseTime('12am'), '00:00');
  assert.equal(parseTime('12pm'), '12:00');
  assert.equal(parseTime('16:30'), '16:30');
  assert.equal(parseTime('9'), '09:00');
  assert.equal(parseTime('13pm'), null);
  assert.equal(parseTime('25:00'), null);
  assert.equal(parseTime('4:75'), null);
  assert.equal(parseTime('soon'), null);
});
