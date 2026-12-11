import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import { Button, Field, SafetyNote, Screen, T } from '@/components/ui';
import { normalisePhone } from '@/lib/phone';
import { friendlyError, isConfigured, supabase } from '@/lib/supabase';
import { colors, isDark, space } from '@/theme';

export default function SignIn() {
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function sendCode() {
    const e164 = normalisePhone(phone);
    if (!e164) {
      setError('Enter a valid phone number, for example 0803 123 4567. Abroad? Start with your country code, like +44.');
      return;
    }
    setError(null);
    setSending(true);
    const { error: err } = await supabase.auth.signInWithOtp({ phone: e164 });
    setSending(false);
    if (err) {
      setError(friendlyError(err));
      return;
    }
    router.push({ pathname: '/verify', params: { phone: e164 } });
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen style={{ justifyContent: 'center', flexGrow: 1 }}>
        <View style={styles.hero}>
          <Image
            source={isDark ? require('@/assets/brand/neebo-lockup-dark.png') : require('@/assets/brand/neebo-lockup-light.png')}
            style={styles.logo}
            contentFit="contain"
            accessibilityLabel="Neebo. Your people. Your place."
          />
          <T variant="heading" style={{ textAlign: 'center' }}>
            Need something? Your neebos have you covered.
          </T>
        </View>

        {!isConfigured ? (
          <SafetyNote>
            Developer note: set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env, then restart. See README.
          </SafetyNote>
        ) : null}

        <Field
          label="Your phone number"
          placeholder="0803 123 4567"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          value={phone}
          onChangeText={setPhone}
          onSubmitEditing={sendCode}
          hint="We'll text you a 6-digit code. Your number is never shown to other neebos."
        />
        {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
        <Button title="Continue" onPress={sendCode} loading={sending} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.lg, marginBottom: space.lg },
  // Full lockup stays above the 160 px minimum from the guidelines.
  logo: { width: 200, height: 212 },
});
