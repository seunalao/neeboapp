import { Redirect, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Button, Field, Screen, T } from '@/components/ui';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors } from '@/theme';

export default function Verify() {
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);

  async function verify() {
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit code from the text message.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.verifyOtp({ phone, token: code, type: 'sms' });
    setBusy(false);
    // On success the auth listener updates the session and the router moves on by itself.
    if (err) setError(friendlyError(err));
  }

  async function resend() {
    const { error: err } = await supabase.auth.signInWithOtp({ phone });
    if (err) setError(friendlyError(err));
    else setResent(true);
  }

  // Arriving here without a number (e.g. a deep link or after sign-out): start again.
  if (!phone) return <Redirect href="/sign-in" />;

  return (
    <Screen edges={[]}>
      <T>We sent a code to {phone}.</T>
      <Field
        label="6-digit code"
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        maxLength={6}
        value={code}
        onChangeText={setCode}
        onSubmitEditing={verify}
        autoFocus
      />
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title="Verify" onPress={verify} loading={busy} />
      <Button title={resent ? 'Code sent again' : 'Send a new code'} variant="quiet" onPress={resend} disabled={resent} />
    </Screen>
  );
}
