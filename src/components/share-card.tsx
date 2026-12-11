// Branded 9:16 cards sized for WhatsApp status (captured at 1080 x 1920).
// Cards never carry phone numbers, exact locations or anything from private chats.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import type { ComponentRef, Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { IconName } from '@/components/ui';
import { brand, fonts, radius } from '@/theme';

// Share cards are images for WhatsApp, so they always use the light brand palette.
const colors = { ...brand, primary: '#14826F', tealText: '#0F6B5D', textMuted: '#4A5B68' };

export const CARD_WIDTH = 360;
export const CARD_HEIGHT = 640;

/** Optional public link to the app, e.g. a store or landing page. Not shown when unset. */
export const APP_LINK = process.env.EXPO_PUBLIC_APP_LINK ?? null;

export type ShareCardData =
  | { type: 'ask'; title: string; category: string; area: string | null; trade: string | null }
  | { type: 'give'; title: string; category: string; area: string | null; photoUrl: string | null }
  | { type: 'block'; name: string; area: string | null; code: string; members: number }
  | { type: 'streak'; name: string; days: number; points: number; helped: number };

const LOOK: Record<ShareCardData['type'], { panel: string; ink: string; icon: IconName; eyebrow: string }> = {
  ask: { panel: colors.primary, ink: colors.white, icon: 'hand-left-outline', eyebrow: 'A neighbour needs a hand' },
  give: { panel: brand.apricotTint, ink: colors.navy, icon: 'gift-outline', eyebrow: 'Free to a good neighbour' },
  block: { panel: colors.sage, ink: colors.navy, icon: 'people-outline', eyebrow: 'Join our Block on Neebo' },
  streak: { panel: colors.navy, ink: colors.white, icon: 'flame', eyebrow: 'Neebo streak' },
};

export type CardRef = ComponentRef<typeof View>;

export function ShareCard({ data, ref }: { data: ShareCardData; ref?: Ref<CardRef> }) {
  const look = LOOK[data.type];
  return (
    <View ref={ref} collapsable={false} style={styles.card}>
      <View style={styles.brand}>
        <Image source={require('@/assets/images/symbol.png')} style={styles.symbol} contentFit="contain" />
        <Text style={styles.wordmark}>neebo</Text>
      </View>

      <View style={[styles.panel, { backgroundColor: look.panel }]}>
        <View style={styles.eyebrowRow}>
          <Ionicons name={look.icon} size={18} color={data.type === 'streak' ? colors.apricot : look.ink} />
          <Text style={[styles.eyebrow, { color: look.ink }]}>{look.eyebrow}</Text>
        </View>
        <Body data={data} ink={look.ink} />
      </View>

      <View style={styles.footer}>
        <Text style={styles.tagline}>I help you, you help me.</Text>
        <Text style={styles.cta}>{footerLine(data)}</Text>
        {APP_LINK ? <Text style={styles.link}>{APP_LINK.replace(/^https?:\/\//, '')}</Text> : null}
      </View>
    </View>
  );
}

function footerLine(data: ShareCardData): string {
  switch (data.type) {
    case 'ask':
      return 'Can you help? Find this ask on the Neebo app.';
    case 'give':
      return 'Want it? Ask for it on the Neebo app. Never pay for a free item.';
    case 'block':
      return 'Get Neebo and join with the code above.';
    case 'streak':
      return 'Join me on Neebo. Help a neighbour today.';
  }
}

function Body({ data, ink }: { data: ShareCardData; ink: string }) {
  const sub = { color: ink, opacity: 0.85 };
  switch (data.type) {
    case 'ask':
      return (
        <>
          <Text style={[styles.title, { color: ink }]} numberOfLines={5}>
            {data.title}
          </Text>
          <Text style={[styles.sub, sub]}>{[data.trade ?? data.category, data.area].filter(Boolean).join(' · ')}</Text>
        </>
      );
    case 'give':
      return (
        <>
          {data.photoUrl ? <Image source={data.photoUrl} style={styles.photo} contentFit="cover" /> : null}
          <Text style={[styles.title, { color: ink }, data.photoUrl && { fontSize: 28, lineHeight: 34 }]} numberOfLines={data.photoUrl ? 2 : 5}>
            {data.title}
          </Text>
          <Text style={[styles.sub, sub]}>{['Free', data.category, data.area].filter(Boolean).join(' · ')}</Text>
        </>
      );
    case 'block':
      return (
        <>
          <Text style={[styles.title, { color: ink }]} numberOfLines={3}>
            {data.name}
          </Text>
          <Text style={[styles.sub, sub]}>
            {[data.area, `${data.members} ${data.members === 1 ? 'neebo' : 'neebos'}`].filter(Boolean).join(' · ')}
          </Text>
          <View style={styles.codeBox}>
            <Text style={[styles.codeLabel, { color: ink }]}>Invite code</Text>
            <Text style={[styles.code, { color: ink }]}>{data.code}</Text>
          </View>
        </>
      );
    case 'streak':
      return (
        <>
          <Text style={[styles.big, { color: ink }]}>{data.days}</Text>
          <Text style={[styles.title, { color: ink, fontSize: 28, lineHeight: 34 }]}>
            {data.days === 1 ? 'day' : 'days'} of helping my neighbours
          </Text>
          <View style={styles.stats}>
            <Stat value={data.points} label="Neebo Points" ink={ink} />
            <Stat value={data.helped} label={data.helped === 1 ? 'Neighbour helped' : 'Neighbours helped'} ink={ink} />
          </View>
          <Text style={[styles.sub, sub]}>{data.name}</Text>
        </>
      );
  }
}

function Stat({ value, label, ink }: { value: number; label: string; ink: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={[styles.statValue, { color: ink }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: ink }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    backgroundColor: colors.cream,
    paddingHorizontal: 28,
    paddingTop: 36,
    paddingBottom: 32,
    justifyContent: 'space-between',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  symbol: { width: 40, height: 38 },
  wordmark: { fontFamily: fonts.display, fontSize: 30, color: colors.navy, letterSpacing: -0.5 },
  panel: { borderRadius: radius.lg + 8, padding: 24, gap: 14 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrow: { fontFamily: fonts.button, fontSize: 15, letterSpacing: 0.3 },
  title: { fontFamily: fonts.title, fontSize: 32, lineHeight: 39 },
  sub: { fontFamily: fonts.label, fontSize: 16 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, backgroundColor: colors.white },
  codeBox: { marginTop: 6, borderRadius: radius.md, borderWidth: 2, borderColor: colors.navy, paddingVertical: 12, alignItems: 'center' },
  codeLabel: { fontFamily: fonts.label, fontSize: 13 },
  code: { fontFamily: fonts.display, fontSize: 40, letterSpacing: 8 },
  big: { fontFamily: fonts.display, fontSize: 96, lineHeight: 100 },
  stats: { flexDirection: 'row', gap: 16, marginTop: 4 },
  statValue: { fontFamily: fonts.display, fontSize: 30 },
  statLabel: { fontFamily: fonts.label, fontSize: 13, opacity: 0.85 },
  footer: { gap: 6 },
  tagline: { fontFamily: fonts.title, fontSize: 22, color: colors.navy },
  cta: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.textMuted },
  link: { fontFamily: fonts.button, fontSize: 15, color: colors.tealText },
});
