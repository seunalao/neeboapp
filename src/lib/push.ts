// Push notification registration and handling (expo-notifications).
// Pushes need a real phone and a development or store build: Expo Go on Android
// doesn't support remote notifications, and the web build only shows in-app Activity.
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { supabase } from './supabase';

export const pushSupported = Platform.OS !== 'web';

// The chat that's open on screen, so its own messages don't pop up as banners.
let activeConversationId: string | null = null;
export function setActiveConversation(id: string | null) {
  activeConversationId = id;
}

export type PushData = { url?: string; notificationId?: string; kind?: string; conversationId?: string | null };

if (pushSupported) {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as PushData;
      const inThisChat = data?.kind === 'message' && !!data.conversationId && data.conversationId === activeConversationId;
      return {
        shouldShowBanner: !inThisChat,
        shouldShowList: !inThisChat,
        shouldPlaySound: !inThisChat,
        shouldSetBadge: true,
      };
    },
  });
}

let registeredToken: string | null = null;

export type PushStatus = 'registered' | 'denied' | 'unsupported' | 'not_configured' | 'error';

async function ensureAndroidChannels() {
  if (Platform.OS !== 'android') return;
  // Channel ids must match channelFor() in supabase/functions/send-push/expo.ts.
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Activity',
    description: 'Responses, asks for help, and when someone chooses you',
    importance: AndroidImportance.HIGH,
    lightColor: '#168C7A',
  });
  await Notifications.setNotificationChannelAsync('messages', {
    name: 'Chats',
    description: 'New messages from neebos',
    importance: AndroidImportance.HIGH,
    lightColor: '#168C7A',
  });
  await Notifications.setNotificationChannelAsync('safety', {
    name: 'Safety check-ins',
    description: 'When a neebo you look out for hasn’t checked in after a trip',
    importance: AndroidImportance.MAX,
    lightColor: '#F2A66F',
  });
}

/** Ask for permission (once) and save this device's push token to the signed-in account. */
export async function registerForPush(): Promise<PushStatus> {
  if (!pushSupported || !Device.isDevice) return 'unsupported';
  try {
    await ensureAndroidChannels();

    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return 'denied';

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) {
      console.warn('Push: no EAS projectId. Run `npx eas-cli@latest init` to add one to app.json.');
      return 'not_configured';
    }

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    const { error } = await supabase.rpc('register_push_token', {
      device_token: token,
      device_platform: Platform.OS === 'ios' ? 'ios' : 'android',
    });
    if (error) throw error;
    registeredToken = token;
    return 'registered';
  } catch (e) {
    console.warn('Push registration failed', e);
    return 'error';
  }
}

/** Stop sending pushes to this device for the signed-in account (call before signing out). */
export async function unregisterPush() {
  if (!registeredToken) return;
  await supabase.from('push_tokens').delete().eq('token', registeredToken);
  registeredToken = null;
}

export async function setAppBadge(count: number) {
  if (!pushSupported) return;
  try {
    await Notifications.setBadgeCountAsync(count);
  } catch {
    // Some Android launchers don't support badges.
  }
}

/**
 * Calls onOpen with the deep link whenever the person taps a notification,
 * including the one that launched the app. Returns an unsubscribe function.
 */
export function onNotificationOpened(onOpen: (data: PushData) => void): () => void {
  if (!pushSupported) return () => {};

  const handle = (response: Notifications.NotificationResponse | null) => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    onOpen(response.notification.request.content.data as PushData);
  };

  handle(Notifications.getLastNotificationResponse());
  Notifications.clearLastNotificationResponse();
  const sub = Notifications.addNotificationResponseReceivedListener(handle);
  return () => sub.remove();
}
