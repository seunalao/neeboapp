import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';

import { Button, Card, ChipGroup, Field, Screen, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { BLOCK_KINDS } from '@/lib/options';
import { friendlyError, supabase } from '@/lib/supabase';
import type { BlockKind } from '@/lib/types';
import { colors, space } from '@/theme';

export default function NewBlock() {
  const { profile } = useAuth();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<BlockKind>('estate');
  const [area, setArea] = useState(profile?.area_name ?? '');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (name.trim().length < 2) {
      setError('Give your Block a name.');
      return;
    }
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('blocks')
      .insert({ name: name.trim(), kind, area_name: area.trim() || null, description: description.trim() || null, is_public: isPublic })
      .select('id')
      .single();
    setBusy(false);
    if (err) setError(friendlyError(err));
    else router.replace({ pathname: '/block/[id]', params: { id: data.id } });
  }

  return (
    <Screen edges={[]}>
      <Field label="Block name" placeholder="e.g. Harmony Estate, Moremi Hall, Yaba Tailors Association" value={name} onChangeText={setName} maxLength={80} />
      <View style={{ gap: space.sm }}>
        <T variant="label" style={{ color: colors.text }}>
          What kind of Block?
        </T>
        <ChipGroup<BlockKind> options={BLOCK_KINDS} selected={[kind]} onToggle={setKind} />
      </View>
      <Field label="Area" placeholder="e.g. Yaba" value={area} onChangeText={setArea} maxLength={80} />
      <Field label="About (optional)" placeholder="Who is this Block for?" value={description} onChangeText={setDescription} multiline maxLength={500} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <T variant="heading">Open to neighbours</T>
            <T variant="label">{isPublic ? 'People in your area can find and join it.' : 'Only people with the invite code can join.'}</T>
          </View>
          <Switch value={isPublic} onValueChange={setIsPublic} trackColor={{ true: colors.teal }} />
        </View>
      </Card>
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title="Start Block" onPress={create} loading={busy} />
    </Screen>
  );
}
