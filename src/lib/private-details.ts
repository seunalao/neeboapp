// Your email: kept in private_details, which only you can read (profiles are public to neebos).
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { supabase } from '@/lib/supabase';

export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function loadMyEmail(): Promise<string | null> {
  const { data } = await supabase.from('private_details').select('email').maybeSingle();
  return (data as { email: string | null } | null)?.email ?? null;
}

export async function saveMyEmail(userId: string, email: string | null) {
  return supabase.from('private_details').upsert({ user_id: userId, email, updated_at: new Date().toISOString() });
}

/** Your email, reloaded each time the screen comes into view. undefined while loading. */
export function useMyEmail(): string | null | undefined {
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  useFocusEffect(
    useCallback(() => {
      loadMyEmail().then(setEmail);
    }, []),
  );
  return email;
}
