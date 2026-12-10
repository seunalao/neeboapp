import * as Sharing from 'expo-sharing';
import type { RefObject } from 'react';
import { Platform, Share } from 'react-native';

import type { CardRef } from '@/components/share-card';
import { captureRef } from 'react-native-view-shot';

/**
 * Turn a rendered card into a 1080 x 1920 PNG and open the share sheet, where people pick
 * WhatsApp and then "My status". Returns 'shared', 'downloaded' (web without file sharing),
 * or 'unavailable'.
 */
export async function shareCardImage(ref: RefObject<CardRef | null>, fileName: string): Promise<'shared' | 'downloaded' | 'unavailable'> {
  if (Platform.OS === 'web') {
    const dataUri = await captureRef(ref, { format: 'png', result: 'data-uri', width: 1080, height: 1920 });
    const blob = await (await fetch(dataUri)).blob();
    const file = new File([blob], `${fileName}.png`, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file] });
      return 'shared';
    }
    const a = document.createElement('a');
    a.href = dataUri;
    a.download = `${fileName}.png`;
    a.click();
    return 'downloaded';
  }
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  const uri = await captureRef(ref, { format: 'png', result: 'tmpfile', width: 1080, height: 1920, fileName });
  await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Share to WhatsApp status' });
  return 'shared';
}

/** Plain-text share, for chats and groups. */
export function shareText(message: string) {
  return Share.share({ message });
}
