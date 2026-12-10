export type TripStatus = 'active' | 'safe' | 'overdue' | 'cancelled';

export type Trip = {
  id: string;
  user_id: string;
  conversation_id: string | null;
  meeting_name: string | null;
  place: string;
  meet_at: string;
  back_by: string;
  status: TripStatus;
  ended_at: string | null;
};

/** "7:30pm", in Lagos time (UTC+1, no daylight saving). */
export function lagosClock(date: Date): string {
  const lagos = new Date(date.getTime() + 60 * 60_000);
  const h = lagos.getUTCHours();
  const m = lagos.getUTCMinutes();
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`;
}

/** The text sent to someone outside Neebo. No exact address unless the person typed one. */
export function tripMessage(t: { place: string; meetingName: string | null; backBy: Date }): string {
  return [
    `I’m heading to ${t.place}${t.meetingName ? ` to meet ${t.meetingName} from Neebo` : ''}.`,
    `I should be back by ${lagosClock(t.backBy)}. If you don’t hear from me by then, please call me.`,
  ].join(' ');
}
