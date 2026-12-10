import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button, Field, Screen, T } from '@/components/ui';
import { friendlyError, supabase } from '@/lib/supabase';
import { colors, space } from '@/theme';

export default function NewPoll() {
  const { blockId } = useLocalSearchParams<{ blockId: string }>();
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filled = options.map((o) => o.trim()).filter(Boolean);

  async function create() {
    if (question.trim().length < 3) return setError('Write your question.');
    if (filled.length < 2) return setError('Add at least two options.');
    if (new Set(filled.map((o) => o.toLowerCase())).size !== filled.length) return setError('Each option should be different.');
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from('polls').insert({ block_id: blockId, question: question.trim(), options: filled });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else router.back();
  }

  return (
    <Screen edges={[]}>
      <Field label="Question" placeholder="e.g. Should we hire a night guard?" value={question} onChangeText={setQuestion} maxLength={200} autoFocus />
      <View style={{ gap: space.sm }}>
        {options.map((o, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Field
                label={`Option ${i + 1}`}
                value={o}
                onChangeText={(text) => setOptions(options.map((x, j) => (j === i ? text : x)))}
                maxLength={80}
              />
            </View>
            {options.length > 2 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove option ${i + 1}`}
                onPress={() => setOptions(options.filter((_, j) => j !== i))}
                style={{ height: 50, justifyContent: 'center', paddingHorizontal: space.xs }}>
                <Ionicons name="close-circle-outline" size={24} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
        ))}
        {options.length < 6 ? <Button title="Add an option" icon="add" variant="quiet" onPress={() => setOptions([...options, ''])} /> : null}
      </View>
      <T variant="label">Everyone in the Block sees the totals, not who voted for what.</T>
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title="Post poll" onPress={create} loading={busy} />
    </Screen>
  );
}
