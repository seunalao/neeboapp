// Lagos-time helpers for streaks and Neebo Hour. Lagos is UTC+1 all year (no daylight saving),
// and these mirror lagos_day() and next_neebo_hour() in the database.
import type { Profile } from './types';

const LAGOS_OFFSET_MS = 60 * 60 * 1000;
export const NEEBO_HOUR_START = 19; // 7pm
export const NEEBO_HOUR_END = 20; // 8pm

/** Calendar date in Lagos as YYYY-MM-DD. */
export function lagosDay(at: Date = new Date()): string {
  return new Date(at.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
}

function lagosHour(at: Date): number {
  return new Date(at.getTime() + LAGOS_OFFSET_MS).getUTCHours();
}

function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The streak as people should see it: a streak whose last day was before yesterday has ended. */
export function streakStatus(profile: Pick<Profile, 'current_streak' | 'last_active_day'> | null, at: Date = new Date()) {
  const today = lagosDay(at);
  const last = profile?.last_active_day ?? null;
  const doneToday = last === today;
  const alive = doneToday || last === addDays(today, -1);
  return { days: alive ? (profile?.current_streak ?? 0) : 0, doneToday };
}

export type NeeboHourState =
  | { live: true; minutesLeft: number }
  | { live: false; startsAt: Date; isToday: boolean };

export function neeboHourState(at: Date = new Date()): NeeboHourState {
  const hour = lagosHour(at);
  if (hour >= NEEBO_HOUR_START && hour < NEEBO_HOUR_END) {
    const lagos = new Date(at.getTime() + LAGOS_OFFSET_MS);
    return { live: true, minutesLeft: 60 - lagos.getUTCMinutes() };
  }
  const isToday = hour < NEEBO_HOUR_START;
  const day = isToday ? lagosDay(at) : addDays(lagosDay(at), 1);
  // 19:00 Lagos is 18:00 UTC.
  return { live: false, startsAt: new Date(`${day}T18:00:00Z`), isToday };
}

/** Short words for when a held give will appear, from the poster's point of view. */
export function dropLabel(at: Date = new Date()): string {
  const state = neeboHourState(at);
  if (state.live) return 'right now: it’s Neebo Hour';
  return state.isToday ? 'tonight at 7pm' : 'tomorrow at 7pm';
}

/** True if a post is still waiting for its Neebo Hour drop. */
export function isPendingDrop(visibleFrom: string | null | undefined, at: Date = new Date()): boolean {
  return !!visibleFrom && new Date(visibleFrom).getTime() > at.getTime();
}
