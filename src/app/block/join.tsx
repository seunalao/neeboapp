import { router } from 'expo-router';
import { useState } from 'react';

import { Button, Field, Screen, T } from '@/components/ui';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors } from '@/theme';

export default function JoinBlock() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('join_block', { code: code.trim() });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else router.replace({ pathname: '/block/[id]', params: { id: data as string } });
  }

  return (
    <Screen edges={[]}>
      <T>Ask a member of the Block for its 6-character invite code.</T>
      <Field label="Invite code" placeholder="e.g. 7K2QXA" autoCapitalize="characters" autoFocus value={code} onChangeText={setCode} maxLength={6} onSubmitEditing={join} />
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title="Join Block" onPress={join} loading={busy} disabled={code.trim().length !== 6} />
    </Screen>
  );
}
