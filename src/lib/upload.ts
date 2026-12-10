import { supabase } from './supabase';

/** Upload a photo into the signed-in user's own folder and return its public URL. */
export async function uploadPhoto(userId: string, uri: string, mimeType?: string | null): Promise<string> {
  const ext = mimeType?.split('/')[1] ?? 'jpg';
  const path = `${userId}/${Date.now()}.${ext}`;
  const body = await (await fetch(uri)).arrayBuffer();
  const { error } = await supabase.storage.from('post-photos').upload(path, body, { contentType: mimeType ?? 'image/jpeg' });
  if (error) throw error;
  return supabase.storage.from('post-photos').getPublicUrl(path).data.publicUrl;
}
