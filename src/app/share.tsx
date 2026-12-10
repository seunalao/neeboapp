// Preview a branded card and share it to WhatsApp status (or anywhere else).
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { APP_LINK, CARD_HEIGHT, CARD_WIDTH, type CardRef, ShareCard, type ShareCardData } from '@/components/share-card';
import { Button, Empty, Loading, SafetyNote, Screen, T } from '@/components/ui';
import { useAuth, useUserId } from '@/lib/auth';
import { streakStatus } from '@/lib/neebo-time';
import { categoryLabel } from '@/lib/options';
import { shareCardImage, shareText } from '@/lib/share';
import { friendlyError, supabase } from '@/lib/supabase';
import type { PostKind } from '@/lib/types';
import { colors, space } from '@/theme';

type Params = { type: 'post' | 'block' | 'streak'; id?: string };

const linkLine = APP_LINK ? `\nGet Neebo: ${APP_LINK}` : '\nGet the Neebo app.';

function messageFor(d: ShareCardData): string {
  switch (d.type) {
    case 'ask':
      return `A neighbour${d.area ? ` in ${d.area}` : ''} needs a hand: "${d.title}". Can you help? Find it on Neebo.${linkLine}`;
    case 'give':
      return `Free to a good neighbour${d.area ? ` in ${d.area}` : ''}: ${d.title}. Ask for it on Neebo. Never pay for a free item.${linkLine}`;
    case 'block':
      return `Join ${d.name} on Neebo so we can help each other out. Invite code: ${d.code}${linkLine}`;
    case 'streak':
      return `${d.days} days of helping my neighbours on Neebo. I help you, you help me.${linkLine}`;
  }
}

export default function ShareScreen() {
  const { type, id } = useLocalSearchParams<Params>();
  const userId = useUserId();
  const { profile } = useAuth();
  const [data, setData] = useState<ShareCardData | null | undefined>(undefined);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const cardRef = useRef<CardRef>(null);
  const { width } = useWindowDimensions();
  const scale = Math.min(1, (Math.min(width, 640) - space.lg * 2) / CARD_WIDTH);

  useEffect(() => {
    (async () => {
      if (type === 'post' && id) {
        const { data: p } = await supabase
          .from('posts')
          .select('kind, title, category, trade, area_name, photo_url, audience, hidden_at')
          .eq('id', id)
          .maybeSingle();
        const post = p as {
          kind: PostKind; title: string; category: string; trade: string | null; area_name: string | null;
          photo_url: string | null; audience: string; hidden_at: string | null;
        } | null;
        if (!post || post.hidden_at) return setData(null);
        // Block and private posts stay inside Neebo; only nearby posts can go on a status.
        if (post.audience !== 'nearby') {
          setBlocked(post.audience === 'block' ? 'This post is only for your Block, so it can’t be shared outside Neebo.' : 'Private posts can’t be shared.');
          return setData(null);
        }
        const category = categoryLabel(post.kind, post.category);
        setData(
          post.kind === 'ask'
            ? { type: 'ask', title: post.title, category, area: post.area_name, trade: post.trade }
            : { type: 'give', title: post.title, category, area: post.area_name, photoUrl: post.photo_url },
        );
      } else if (type === 'block' && id) {
        const [{ data: b }, { count }] = await Promise.all([
          supabase.from('blocks').select('name, area_name, invite_code').eq('id', id).maybeSingle(),
          supabase.from('block_members').select('user_id', { count: 'exact', head: true }).eq('block_id', id),
        ]);
        const block = b as { name: string; area_name: string | null; invite_code: string } | null;
        setData(block ? { type: 'block', name: block.name, area: block.area_name, code: block.invite_code, members: count ?? 1 } : null);
      } else if (type === 'streak') {
        const { count } = await supabase.from('responses').select('id', { count: 'exact', head: true }).eq('responder_id', userId).eq('status', 'chosen');
        setData({
          type: 'streak',
          name: profile?.display_name ?? 'A neebo',
          days: profile ? streakStatus(profile).days : 0,
          points: profile?.points ?? 0,
          helped: count ?? 0,
        });
      } else {
        setData(null);
      }
    })();
  }, [type, id, userId, profile]);

  async function shareImage() {
    setBusy(true);
    setNote(null);
    try {
      const result = await shareCardImage(cardRef, `neebo-${data!.type}`);
      if (result === 'downloaded') setNote('Saved the picture. Open WhatsApp, tap Status, and add it from your photos.');
      if (result === 'unavailable') setNote('Sharing isn’t available on this device. Try “Share as a message”.');
    } catch (e) {
      // Closing the share sheet without picking an app isn't an error worth showing.
      const msg = friendlyError(e);
      if (!/abort|cancel/i.test(msg)) setNote(msg);
    }
    setBusy(false);
  }

  if (data === undefined) return <Loading />;
  if (data === null)
    return (
      <Screen edges={[]}>
        <Empty icon="share-social-outline" title="Can’t share this" body={blocked ?? 'This isn’t available to share any more.'} />
      </Screen>
    );

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Share' }} />
      <T style={{ color: colors.textMuted }}>Post it on your WhatsApp status so neighbours who aren’t on Neebo yet can see it.</T>
      <View style={[styles.previewBox, { width: CARD_WIDTH * scale, height: CARD_HEIGHT * scale }]}>
        <View style={{ transform: [{ scale }], transformOrigin: 'top left' }}>
          <ShareCard ref={cardRef} data={data} />
        </View>
      </View>
      <Button title="Share to WhatsApp status" icon="logo-whatsapp" onPress={shareImage} loading={busy} />
      <Button title="Share as a message" icon="chatbubble-outline" variant="secondary" onPress={() => shareText(messageFor(data))} />
      {note ? <T style={{ color: colors.textMuted }}>{note}</T> : null}
      <SafetyNote>Cards show your rough area only, never your number or address.</SafetyNote>
    </Screen>
  );
}

const styles = StyleSheet.create({
  previewBox: {
    alignSelf: 'center',
    overflow: 'hidden',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
