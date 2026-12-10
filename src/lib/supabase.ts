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
    not_your_job: 'You can only rate pros you chose on your own asks.',
    job_not_done: 'You can rate a pro once you’ve chosen them for the job.',
    not_a_pro: 'This neebo doesn’t have a pro profile.',
    invalid_rating: 'Pick between 1 and 5 stars.',
    cannot_start_chat: 'You can message pros, or neebos who share a Block with you.',
    cannot_chat_with_self: 'That’s you.',
    account_suspended: 'Your account is on hold, so you can’t post or chat for now. Message the Neebo team from Me › Help and support.',
    staff_only: 'Only the Neebo team can do that.',
    guardian_not_in_your_blocks: 'You can only pick neebos who share a Block with you.',
    too_many_guardians: 'Pick up to 5 neebos.',
    back_by_in_past: 'Pick a time later than now.',
    trip_not_found: 'This trip has already ended.',
    not_your_chat: 'That chat isn’t yours.',
    cannot_suspend_self: 'You can’t put your own account on hold.',
    no_post_to_hide: 'This report isn’t about a post.',
    no_user_to_suspend: 'This report doesn’t name a person.',
    // Pay
    invalid_service: 'Pick what you’re paying for.',
    invalid_provider: 'Pick a provider.',
    invalid_number: 'Enter a Nigerian mobile number, e.g. 0803 123 4567.',
    invalid_account: 'Check the meter or smartcard number.',
    invalid_meter_type: 'Pick prepaid or postpaid.',
    invalid_plan: 'That plan isn’t available any more. Pick another.',
    invalid_amount: 'Check the amount.',
    customer_not_found: 'We couldn’t find that account. Check the number and provider.',
    not_your_bill: 'Only the neebo who was chosen can pay this bill, and only once.',
    not_your_neebo: 'You can pay for neebos who share a Block with you.',
    too_many_payments: 'That’s a lot of payments in an hour. Please wait a little and try again.',
    price_changed: 'The price of this plan has changed. Ask your neebo to update the bill.',
    checkout_unavailable: 'Paystack isn’t responding right now. Nothing was charged. Please try again.',
    pay_unavailable: 'Pay isn’t available right now. Please try again later.',
    payment_not_found: 'We couldn’t find that payment.',
  };
  for (const [code, text] of Object.entries(known)) {
    if (message.includes(code)) return text;
  }
  return message || 'Something went wrong. Please try again.';
}
