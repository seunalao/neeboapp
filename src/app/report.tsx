import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Button, ChipGroup, Field, Screen, T } from '@/components/ui';
import { REPORT_REASONS } from '@/lib/options';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors } from '@/theme';

export default function Report() {
  const { postId, userId, conversationId } = useLocalSearchParams<{ postId?: string; userId?: string; conversationId?: string }>();
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from('reports').insert({
      reason,
      details: details.trim() || null,
      post_id: postId ?? null,
      reported_user_id: userId ?? null,
      conversation_id: conversationId ?? null,
    });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else setDone(true);
  }

  if (done) {
    return (
      <Screen edges={[]}>
        <T variant="title">Thanks for telling us</T>
        <T>The Neebo team will look into this. If you ever feel unsafe, leave and contact someone you trust or the emergency services.</T>
        <Button title="Done" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen edges={[]}>
      <T variant="heading">What happened?</T>
      <ChipGroup options={REPORT_REASONS} selected={[reason]} onToggle={setReason} />
      <Field label="Anything else we should know? (optional)" value={details} onChangeText={setDetails} multiline maxLength={1000} />
      <T variant="label">The person you report won’t be told who reported them.</T>
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title="Send report" onPress={submit} loading={busy} disabled={!reason} />
    </Screen>
  );
}
