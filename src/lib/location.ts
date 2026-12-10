import * as Location from 'expo-location';

export type ApproxLocation = { lat: number; lng: number; areaName: string | null };

// Round to about 1 km. The database rounds again, but we never send more than we need.
const coarsen = (n: number) => Math.round(n * 100) / 100;

/** Ask for coarse location and return an approximate point plus a neighbourhood name. */
export async function getApproxLocation(): Promise<ApproxLocation | null> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') return null;

  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
  const lat = coarsen(pos.coords.latitude);
  const lng = coarsen(pos.coords.longitude);

  let areaName: string | null = null;
  try {
    const [place] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    areaName = place?.district ?? place?.subregion ?? place?.city ?? null;
  } catch {
    // Reverse geocoding isn't available everywhere (for example on web); the user can type their area.
  }
  return { lat, lng, areaName };
}

/** "about 2 km, Yaba" — never an address. */
export function describeDistance(distanceKm: number | null, areaName: string | null): string {
  const parts: string[] = [];
  if (distanceKm != null) {
    parts.push(distanceKm < 1 ? 'under 1 km' : `about ${Math.round(distanceKm)} km`);
  }
  if (areaName) parts.push(areaName);
  return parts.join(', ');
}

export function timeAgo(iso: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days}d ago`;
}

/** Great-circle distance in km; mirrors public.distance_km in the database. */
export function distanceKm(
  a: { lat: number | null; lng: number | null },
  b: { lat: number | null; lng: number | null },
): number | null {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}
