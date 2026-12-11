import { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold } from '@expo-google-fonts/dm-sans';
import { Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold, useFonts } from '@expo-google-fonts/manrope';
import { Ionicons } from '@expo/vector-icons';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform, Pressable } from 'react-native';

import { Button, Loading, Screen, T } from '@/components/ui';
import { AuthProvider, useAuth } from '@/lib/auth';
import { NotificationsProvider } from '@/lib/notifications';
import { colors, fonts, isDark } from '@/theme';

SplashScreen.preventAutoHideAsync();

// The web page behind the app (seen when you over-scroll) and the browser bar follow the theme.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  document.documentElement.style.backgroundColor = colors.background;
  document.body.style.backgroundColor = colors.background;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colors.background);
}

const base = isDark ? DarkTheme : DefaultTheme;
const theme = {
  ...base,
  colors: { ...base.colors, background: colors.background, primary: colors.teal, text: colors.navy, card: colors.background },
};

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
  });

  return (
    <ThemeProvider value={theme}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <AuthProvider>
        <NotificationsProvider>{fontsLoaded ? <RootNavigator /> : null}</NotificationsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

function RootNavigator() {
  const { session, profile, loading, profileError } = useAuth();
  const ready = !loading && (!session || profile !== null || profileError !== null);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return <Loading />;
  if (session && !profile) return <CannotLoad message={profileError} />;

  const signedIn = Boolean(session);
  const onboarded = Boolean(profile?.onboarded);

  return (
    <Stack
      screenOptions={({ route, navigation }) => ({
        // After a web reload (e.g. changing the theme) a screen can be the only one in the stack,
        // which leaves no back arrow. Show one anyway, going to where that screen lives.
        headerLeft: navigation.canGoBack() ? undefined : () => <BackTo href={ME_SCREENS.includes(route.name) ? '/me' : '/'} />,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.navy,
        headerTitleStyle: { fontFamily: fonts.heading },
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: colors.background },
      })}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="verify" options={{ title: 'Enter your code' }} />
      </Stack.Protected>

      <Stack.Protected guard={signedIn && !onboarded}>
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
      </Stack.Protected>

      <Stack.Protected guard={signedIn && onboarded}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="compose" options={{ presentation: 'modal', title: 'New post' }} />
        <Stack.Screen name="post/[id]" options={{ title: '' }} />
        <Stack.Screen name="chat/[id]" options={{ title: 'Chat' }} />
        <Stack.Screen name="block/[id]" options={{ title: '' }} />
        <Stack.Screen name="block/new" options={{ presentation: 'modal', title: 'Start a Block' }} />
        <Stack.Screen name="block/join" options={{ presentation: 'modal', title: 'Join a Block' }} />
        <Stack.Screen name="report" options={{ presentation: 'modal', title: 'Report' }} />
        <Stack.Screen name="edit-profile" options={{ title: 'Edit profile' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="activity" options={{ title: 'Activity' }} />
        <Stack.Screen name="talk/[id]" options={{ title: 'Block chat' }} />
        <Stack.Screen name="new-poll" options={{ presentation: 'modal', title: 'New poll' }} />
        <Stack.Screen name="new-plan" options={{ presentation: 'modal', title: 'New plan' }} />
        <Stack.Screen name="pros" options={{ title: 'Find a pro' }} />
        <Stack.Screen name="pro/[id]" options={{ title: '' }} />
        <Stack.Screen name="pro-edit" options={{ title: 'Your pro profile' }} />
        <Stack.Screen name="support" options={{ title: 'Help and support' }} />
        <Stack.Screen name="staff" options={{ title: 'Neebo team' }} />
        <Stack.Screen name="share" options={{ presentation: 'modal', title: 'Share' }} />
        <Stack.Screen name="trip/new" options={{ presentation: 'modal', title: 'Share my trip' }} />
        <Stack.Screen name="trip/[id]" options={{ title: 'Trip' }} />
        <Stack.Screen name="pay/new" options={{ presentation: 'modal', title: 'Pay' }} />
        <Stack.Screen name="pay/[id]" options={{ title: 'Payment' }} />
        <Stack.Screen name="pay/return" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}

/** Screens opened from Me: their back arrow returns there. */
const ME_SCREENS = ['settings', 'edit-profile', 'pro-edit', 'support', 'staff'];

function BackTo({ href }: { href: '/me' | '/' }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      hitSlop={12}
      onPress={() => router.replace(href)}
      style={{ paddingRight: 8 }}>
      <Ionicons name="chevron-back" size={28} color={colors.navy} />
    </Pressable>
  );
}

/** Signed in, but the profile couldn't be loaded. Says why instead of spinning forever. */
function CannotLoad({ message }: { message: string | null }) {
  const { refreshProfile, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <Screen>
      <T variant="title">We couldn’t load your account</T>
      <T style={{ color: colors.textMuted }}>Check your internet connection and try again.</T>
      {message ? <T variant="label">Details: {message}</T> : null}
      <Button
        title="Try again"
        loading={busy}
        onPress={async () => {
          setBusy(true);
          await refreshProfile();
          setBusy(false);
        }}
      />
      <Button title="Sign out" variant="quiet" onPress={signOut} />
    </Screen>
  );
}
