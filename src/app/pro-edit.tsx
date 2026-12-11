// Set up or edit your pro profile: what you do, your work, and your association.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { Button, Card, ChipGroup, Field, Loading, SafetyNote, Screen, T } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { PRO_TRADES } from '@/lib/options';
import { friendlyError, supabase } from '@/lib/supabase';
import { uploadPhoto } from '@/lib/upload';
import { colors, radius, space } from '@/theme';

const MAX_PHOTOS = 6;
const OTHER = 'Other';
const TRADE_OPTIONS = [...PRO_TRADES, OTHER];

type Existing = {
  business_name: string | null;
  trade: string;
  bio: string | null;
  services: string | null;
  association: string | null;
  association_confirmed: boolean;
  work_photos: string[];
  available: boolean;
};

export default function ProEdit() {
  const userId = useUserId();
  const { profile, refreshProfile } = useAuth();
  const [existing, setExisting] = useState<Existing | null | undefined>(undefined);
  const [trade, setTrade] = useState<string | null>(null);
  // A trade that isn't in the list, typed in after picking "Other".
  const [ownTrade, setOwnTrade] = useState('');
  const [business, setBusiness] = useState('');
  const [bio, setBio] = useState('');
  const [services, setServices] = useState('');
  const [association, setAssociation] = useState('');
  const [available, setAvailable] = useState(true);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from('pro_profiles')
      .select('business_name, trade, bio, services, association, association_confirmed, work_photos, available')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data }) => {
        const p = data as Existing | null;
        setExisting(p);
        const current = p?.trade ?? profile?.trades?.find((t) => PRO_TRADES.includes(t)) ?? null;
        if (current && !PRO_TRADES.includes(current)) {
          setTrade(OTHER);
          setOwnTrade(current);
        } else setTrade(current);
        setBusiness(p?.business_name ?? '');
        setBio(p?.bio ?? '');
        setServices(p?.services ?? '');
        setAssociation(p?.association ?? '');
        setAvailable(p?.available ?? true);
        setPhotos(p?.work_photos ?? []);
      });
    // Load once; the profile's trades only seed a new pro profile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  async function addPhoto() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, allowsEditing: true, aspect: [1, 1] });
    if (result.canceled) return;
    setUploading(true);
    setError(null);
    try {
      const asset = result.assets[0];
      const url = await uploadPhoto(userId, asset.uri, asset.mimeType);
      setPhotos((list) => [...list, url].slice(0, MAX_PHOTOS));
    } catch (e) {
      setError(friendlyError(e));
    }
    setUploading(false);
  }

  async function save() {
    const chosen = trade === OTHER ? ownTrade.trim() : trade;
    if (!chosen) {
      setError(trade === OTHER ? 'Type your trade.' : 'Pick your main trade.');
      return;
    }
    if (chosen.length < 2) {
      setError('Your trade needs at least 2 letters.');
      return;
    }
    setBusy(true);
    setError(null);
    const fields = {
      trade: chosen,
      business_name: business.trim() || null,
      bio: bio.trim() || null,
      services: services.trim() || null,
      association: association.trim() || null,
      available,
      work_photos: photos,
    };
    const { error: err } = existing
      ? await supabase.from('pro_profiles').update(fields).eq('user_id', userId)
      : await supabase.from('pro_profiles').insert({ user_id: userId, ...fields });
    if (!err && !profile?.trades?.includes(chosen)) {
      // Keep the trade on the main profile so service asks for it reach this pro.
      await supabase
        .from('profiles')
        .update({ trades: [...(profile?.trades ?? []), chosen] })
        .eq('id', userId);
      await refreshProfile();
    }
    setBusy(false);
    if (err) {
      setError(friendlyError(err));
      return;
    }
    router.back();
  }

  if (existing === undefined) return <Loading />;

  const associationChanged = existing?.association_confirmed && association.trim() !== (existing.association ?? '');

  return (
    <Screen edges={[]}>
      <T style={{ color: colors.textMuted }}>
        Neighbours who need your trade can find you, see your work and message you. Ratings come from jobs you do through Neebo.
      </T>

      <View style={{ gap: space.sm }}>
        <T variant="label" style={{ color: colors.text }}>
          Main trade
        </T>
        <ChipGroup options={TRADE_OPTIONS} selected={trade ? [trade] : []} onToggle={setTrade} />
      </View>
      {trade === OTHER ? (
        <Field
          label="Your trade"
          value={ownTrade}
          onChangeText={setOwnTrade}
          maxLength={40}
          autoCapitalize="words"
          placeholder="e.g. Photographer, Painter, Event planner"
          hint="Neighbours can find you by typing this under Others in Find a pro."
        />
      ) : null}

      <Field label="Business name (optional)" value={business} onChangeText={setBusiness} maxLength={80} placeholder="e.g. Tunde Fixes" />
      <Field
        label="About you"
        value={bio}
        onChangeText={setBio}
        maxLength={1000}
        multiline
        placeholder="How long you’ve done this, what you’re good at"
        style={{ minHeight: 96, textAlignVertical: 'top' }}
      />
      <Field
        label="Services and prices"
        value={services}
        onChangeText={setServices}
        maxLength={500}
        multiline
        placeholder="e.g. Tap repairs from ₦5,000. Call-out within Yaba."
        style={{ minHeight: 72, textAlignVertical: 'top' }}
      />
      <Field
        label="Association or union (optional)"
        value={association}
        onChangeText={setAssociation}
        maxLength={120}
        placeholder="e.g. Lagos State Plumbers Association"
        hint={
          associationChanged
            ? 'Changing this removes the confirmed tick until the Neebo team checks it again.'
            : existing?.association_confirmed
              ? 'Confirmed by the Neebo team.'
              : 'Shows as “not yet confirmed” until the Neebo team checks it.'
        }
      />

      <View style={{ gap: space.sm }}>
        <T variant="label" style={{ color: colors.text }}>
          Photos of your work ({photos.length}/{MAX_PHOTOS})
        </T>
        <View style={styles.grid}>
          {photos.map((url) => (
            <View key={url} style={styles.photo}>
              <Image source={url} style={StyleSheet.absoluteFill} contentFit="cover" />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove photo"
                hitSlop={8}
                style={styles.remove}
                onPress={() => setPhotos((list) => list.filter((u) => u !== url))}>
                <Ionicons name="close" size={16} color={colors.surface} />
              </Pressable>
            </View>
          ))}
          {photos.length < MAX_PHOTOS ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Add a work photo" onPress={addPhoto} disabled={uploading} style={[styles.photo, styles.add]}>
              <Ionicons name={uploading ? 'hourglass-outline' : 'add'} size={28} color={colors.navy} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <Card tone="sage">
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <T variant="heading">Taking jobs</T>
            <T variant="label">Turn off when you’re fully booked or away.</T>
          </View>
          <Switch value={available} onValueChange={setAvailable} trackColor={{ true: colors.primary }} accessibilityLabel="Taking jobs" />
        </View>
      </Card>

      <SafetyNote>Customers pay you directly. Agree the price and the work before you start.</SafetyNote>
      {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      <Button title={existing ? 'Save' : 'Create pro profile'} onPress={save} loading={busy} disabled={uploading} />
      {existing ? <Button title="View my pro page" variant="quiet" onPress={() => router.replace({ pathname: '/pro/[id]', params: { id: userId } })} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  photo: { width: 96, height: 96, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.sage },
  add: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.navy },
  remove: { position: 'absolute', top: 4, right: 4, backgroundColor: colors.navy, borderRadius: 12, padding: 2 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
