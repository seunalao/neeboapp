import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Platform, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Tabs } from 'expo-router/js-tabs';

import type { IconName } from '@/components/ui';
import { useNotificationCounts } from '@/lib/notifications';
import { colors, fonts } from '@/theme';

function icon(name: IconName) {
  function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Ionicons name={name} color={color as string} size={size} />;
  }
  return TabIcon;
}

/** Opened from a phone's home screen as a web app (no browser bars around it). */
function isHomeScreenWebApp(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

// As a home-screen web app, iPhones don't always report the space the home indicator needs, so the
// tab labels ended up under it. Make sure there's always room at the bottom there.
const MIN_HOME_INDICATOR_SPACE = 28;

export default function TabsLayout() {
  const { chats } = useNotificationCounts();
  const insets = useSafeAreaInsets();
  const extraBottom = isHomeScreenWebApp() ? Math.max(0, MIN_HOME_INDICATOR_SPACE - insets.bottom) : 0;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.tealText,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontFamily: fonts.label, fontSize: 12 },
        tabBarStyle: [
          { backgroundColor: colors.white, borderTopColor: colors.border },
          extraBottom ? { height: 49 + insets.bottom + extraBottom, paddingBottom: insets.bottom + extraBottom } : null,
        ],
      }}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home-outline') }} />
      <Tabs.Screen name="blocks" options={{ title: 'Blocks', tabBarIcon: icon('people-outline') }} />
      <Tabs.Screen
        name="post"
        options={{ title: 'Post', tabBarIcon: icon('add-circle'), tabBarActiveTintColor: colors.teal }}
        listeners={{
          tabPress: (e) => {
            // "Post" opens the composer as a modal instead of switching tabs.
            e.preventDefault();
            router.push('/compose');
          },
        }}
      />
      <Tabs.Screen
        name="chats"
        options={{
          title: 'Chats',
          tabBarIcon: icon('chatbubbles-outline'),
          tabBarBadge: chats > 0 ? (chats > 9 ? '9+' : chats) : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.apricot, color: colors.navy, fontFamily: fonts.label },
        }}
      />
      <Tabs.Screen name="pay" options={{ title: 'Pay', tabBarIcon: icon('wallet-outline') }} />
      <Tabs.Screen name="me" options={{ title: 'Me', tabBarIcon: icon('person-circle-outline') }} />
    </Tabs>
  );
}
