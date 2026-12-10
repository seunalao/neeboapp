import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const isConfigured = Boolean(url && anonKey);

export const supabase = createClient(url ?? 'http://localhost:54321', anonKey ?? 'missing-key', {
  auth: {
    storage: Platform.OS === 'web' ? undefined : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Refresh the session only while the app is in the foreground.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

// Turn database error codes into words people can act on.
export function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  const known: Record<string, string> = {
    block_limit_reached: 'The free plan includes up to 5 Blocks. Leave one to join another.',
    block_not_found: "We couldn't find that Block. Check the invite code and try again.",
    not_a_block_member: 'You can only post to Blocks you belong to.',
    post_not_open: 'This post has already been matched.',
    post_not_found: "This post isn't available any more.",
    cannot_respond_to_own_post: "That's your own post.",
    not_post_owner: 'Only the person who posted can choose.',
    poll_closed: 'This poll has closed.',
    invalid_option: 'That option isn’t in the poll.',
    poll_not_found: 'This poll isn’t available any more.',
    plan_not_found: 'This plan isn’t available any more.',
  };
  for (const [code, text] of Object.entries(known)) {
    if (message.includes(code)) return text;
  }
  return message || 'Something went wrong. Please try again.';
}
