import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { BillForm, billProblem, billRow, emptyBill, type BillDraft } from '@/components/bill-form';
import { OnHoldNotice } from '@/components/on-hold';
import { Button, Card, Chip, ChipGroup, Field, SafetyNote, Screen, T } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { localPhone } from '@/lib/pay';
import { fetchMyNeebos, useMyBlocks, type Neebo } from '@/lib/my-blocks';
import { dropLabel, neeboHourState } from '@/lib/neebo-time';
import { ASK_CATEGORIES, GIVE_CATEGORIES, TRADES } from '@/lib/options';
import { friendlyError, supabase } from '@/lib/supabase';
import { uploadPhoto } from '@/lib/upload';
import type { Audience, PostKind } from '@/lib/types';
import { colors, radius, space } from '@/theme';

export default function Compose() {
  const params = useLocalSearchParams<{ kind?: PostKind; blockId?: string; to?: string; category?: string }>();
  const userId = useUserId();
  const { session, profile } = useAuth();
  const { blocks } = useMyBlocks();

  const [kind, setKind] = useState<PostKind>(params.kind === 'give' ? 'give' : 'ask');
  const [category, setCategory] = useState<string>(params.category ?? '');
  const [trade, setTrade] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [neeboHour, setNeeboHour] = useState(true);
  const [audience, setAudience] = useState<Audience>(params.to ? 'private' : params.blockId ? 'block' : 'nearby');
  const [blockId, setBlockId] = useState<string | null>(params.blockId ?? null);
  const [recipientId, setRecipientId] = useState<string | null>(params.to ?? null);
  const [withBill, setWithBill] = useState(params.category === 'bill');
  const [bill, setBill] = useState<BillDraft>(() => emptyBill(localPhone(session?.user.phone ?? '') ?? ''));
  const [neebos, setNeebos] = useState<Neebo[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (audience === 'private' && neebos.length === 0) fetchMyNeebos(userId).then(setNeebos);
  }, [audience, neebos.length, userId]);

  const categories = kind === 'ask' ? ASK_CATEGORIES : GIVE_CATEGORIES;

  async function pickPhoto() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, allowsEditing: true, aspect: [1, 1] });
    if (!result.canceled) setPhoto(result.assets[0]);
  }

  const hasBill = kind === 'ask' && category === 'bill' && withBill;

  function validate(): string | null {
    if (!category) return kind === 'ask' ? 'What kind of help do you need?' : 'Pick a category.';
    if (title.trim().length < 3) return 'Add a short title.';
    if (kind === 'give' && !photo && !body.trim()) return 'Add a photo or a short description so neighbours know what it is.';
    if (audience === 'block' && !blockId) return 'Choose a Block.';
    if (audience === 'private' && !recipientId) return 'Choose a neebo.';
    if (hasBill) return billProblem(bill);
    return null;
  }

  async function submit() {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const photoUrl = photo ? await uploadPhoto(userId, photo.uri, photo.mimeType) : null;
      const { data, error: err } = await supabase
        .from('posts')
        .insert({
          kind,
          category,
          trade: kind === 'ask' && category === 'service' ? trade : null,
          title: title.trim(),
          body: body.trim() || null,
          photo_url: photoUrl,
          neebo_hour: kind === 'give' && neeboHour,
          audience,
          block_id: audience === 'block' ? blockId : null,
          recipient_id: audience === 'private' ? recipientId : null,
          area_name: profile?.area_name,
          approx_lat: profile?.approx_lat,
          approx_lng: profile?.approx_lng,
        })
        .select('id')
        .single();
      if (err) throw err;
      if (hasBill) {
        const { error: billErr } = await supabase.from('bill_requests').insert(billRow(data.id, bill));
        if (billErr) setError('Your ask is up, but the bill details didn’t save. You can still share them in chat.');
      }
      router.replace({ pathname: '/post/[id]', params: { id: data.id } });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen edges={[]}>
      <OnHoldNotice />
      <View style={styles.kindRow}>
        <Chip label="I need something" selected={kind === 'ask'} onPress={() => { setKind('ask'); setCategory(''); }} />
        <Chip label="I have something to give" selected={kind === 'give'} onPress={() => { setKind('give'); setCategory(''); }} />
      </View>

      <T variant="title">{kind === 'ask' ? 'What do you need today?' : 'Someone nearby might need this.'}</T>

      <ChipGroup options={categories} selected={[category]} onToggle={setCategory} />

      {kind === 'ask' && category === 'service' ? (
        <View style={{ gap: space.sm }}>
          <T variant="heading">What kind of pro? (optional)</T>
          <T variant="label">Pick one and we’ll alert matching pros near you.</T>
          <ChipGroup
            options={TRADES.filter((t) => t !== 'Other')}
            selected={trade ? [trade] : []}
            onToggle={(t) => setTrade(trade === t ? null : t)}
          />
        </View>
      ) : null}

      <Field
        label={kind === 'ask' ? 'Your ask' : 'What are you giving away?'}
        placeholder={kind === 'ask' ? 'e.g. Need a reliable electrician this weekend' : 'e.g. Standing fan, works fine'}
        value={title}
        onChangeText={setTitle}
        maxLength={120}
      />
      <Field
        label="Details (optional)"
        placeholder={kind === 'ask' ? 'When, where, anything that helps' : 'Condition, size, best time to pick up'}
        value={body}
        onChangeText={setBody}
        multiline
        maxLength={1000}
      />

      {kind === 'ask' && category === 'bill' ? (
        <>
          <View style={styles.switchRow}>
            <T style={{ flex: 1 }}>Let a neebo pay it in the app</T>
            <Switch accessibilityLabel="Add bill details" value={withBill} onValueChange={setWithBill} trackColor={{ true: colors.teal }} />
          </View>
          {withBill ? <BillForm value={bill} onChange={setBill} /> : null}
        </>
      ) : null}

      {kind === 'give' && (
        <Pressable accessibilityRole="button" accessibilityLabel="Add a photo" onPress={pickPhoto} style={styles.photoBox}>
          {photo ? (
            <Image source={photo.uri} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <View style={{ alignItems: 'center', gap: space.xs }}>
              <Ionicons name="camera-outline" size={28} color={colors.navy} />
              <T variant="label">Add a photo</T>
            </View>
          )}
        </Pressable>
      )}

      {kind === 'give' && !neeboHourState().live ? (
        <Card>
          <View style={styles.switchRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <T variant="heading" style={{ fontSize: 17 }}>
                Drop it at Neebo Hour
              </T>
              <T variant="label">
                {neeboHour
                  ? `Your item appears for everyone ${dropLabel()}, when neighbours are looking for free stuff.`
                  : 'Your item appears straight away.'}
              </T>
            </View>
            <Switch accessibilityLabel="Drop it at Neebo Hour" value={neeboHour} onValueChange={setNeeboHour} trackColor={{ true: colors.teal }} />
          </View>
        </Card>
      ) : null}

      <View style={{ gap: space.sm }}>
        <T variant="heading">Who should see this?</T>
        <View style={styles.kindRow}>
          <Chip label={`Nearby${profile?.area_name ? ` (${profile.area_name})` : ''}`} selected={audience === 'nearby'} onPress={() => setAudience('nearby')} />
          <Chip label="A Block" selected={audience === 'block'} onPress={() => setAudience('block')} />
          {kind === 'ask' ? <Chip label="One neebo, privately" selected={audience === 'private'} onPress={() => setAudience('private')} /> : null}
        </View>

        {audience === 'block' &&
          (blocks.length ? (
            <ChipGroup options={blocks.map((b) => ({ value: b.id, label: b.name }))} selected={blockId ? [blockId] : []} onToggle={setBlockId} />
          ) : (
            <T variant="label">You haven’t joined a Block yet. Find one in the Blocks tab.</T>
          ))}

        {audience === 'private' &&
          (neebos.length ? (
            <ChipGroup
              options={neebos.map((n) => ({ value: n.id, label: n.display_name ?? 'Neebo' }))}
              selected={recipientId ? [recipientId] : []}
              onToggle={setRecipientId}
            />
          ) : (
            <T variant="label">People who share a Block with you appear here.</T>
          ))}
      </View>

      <SafetyNote>
        {kind === 'ask'
          ? 'Asks are never for cash. Chat in the app and never pay before you see it.'
          : 'Gives are free. Meet in a public place, and report anyone who asks you for money.'}
      </SafetyNote>

      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title={kind === 'ask' ? 'Post my ask' : 'Post my give'} onPress={submit} loading={saving} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  kindRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  photoBox: {
    height: 160,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.textMuted,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
