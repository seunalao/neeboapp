import { router } from 'expo-router';

import { Button, Card, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { APRICOT_TINT } from '@/components/daily';

/** Shown while the Neebo team has put this account on hold after a report. */
export function OnHoldNotice() {
  const { profile } = useAuth();
  if (!profile?.suspended_until || new Date(profile.suspended_until) <= new Date()) return null;
  const until = new Date(profile.suspended_until).toLocaleDateString('en-NG', { day: 'numeric', month: 'long' });
  return (
    <Card style={{ backgroundColor: APRICOT_TINT, borderColor: APRICOT_TINT }}>
      <T variant="heading">Your account is on hold until {until}</T>
      <T>
        You can still read, but you can’t post, respond or chat for now
        {profile.suspension_reason ? ` (${profile.suspension_reason})` : ''}. If you think this is a mistake, message the Neebo team.
      </T>
      <Button title="Message the Neebo team" variant="secondary" onPress={() => router.push('/support')} />
    </Card>
  );
}
