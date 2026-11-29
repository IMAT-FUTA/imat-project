/**
 * Per-defect "Get directions" links.
 *
 * FUTA Navigator (https://futa-navigator.pages.dev) is the primary target.
 * Its share-link format was read from the site's own shipped code on
 * 29 Nov 2026: `https://futa-navigator.pages.dev/#s=LNG,LAT&n=LABEL`
 * (longitude FIRST — the app stores coordinates [lng, lat] internally).
 * Opening such a link sets the spot as the destination in its 3D map, so
 * the visitor gets turn-by-turn walking/biking/driving directions to it.
 * Google Maps directions is the fallback for anyone who prefers it.
 */

export const FUTA_NAVIGATOR_URL = "https://futa-navigator.pages.dev";

export function navigatorDirectionsUrl(lat: number, lng: number, label?: string): string {
  const hash = `#s=${lng.toFixed(6)},${lat.toFixed(6)}` + (label ? `&n=${encodeURIComponent(label)}` : "");
  return `${FUTA_NAVIGATOR_URL}/${hash}`;
}

export function googleMapsDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}
