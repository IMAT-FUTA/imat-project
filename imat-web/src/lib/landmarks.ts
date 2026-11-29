/**
 * Verified FUTA campus landmarks for the map.
 *
 * Coordinates come ONLY from the campus research report
 * (~/workspace/research_notes/futa-campus-map-zones-20261129-0455/report.md):
 * the school/building coordinates are from the noise study cited there.
 * Two additions are flagged in their entries: North Gate comes from a live
 * OpenStreetMap Nominatim lookup (29 Nov 2026), and the two pitches from
 * the Mapcarta entries cited in the report. South Gate, West Gate and the
 * library have NO verified coordinate, so they have no pin — do not invent
 * one. If a coordinate is ever corrected, change it here and the map,
 * search, picker and zone anchors all follow.
 */

export type LandmarkKind =
  | "School"
  | "Lecture theatre"
  | "Hostel"
  | "Student life"
  | "Administration"
  | "Sports"
  | "Gate"
  | "Campus";

export type CampusLandmark = {
  id: string;
  name: string;
  kind: LandmarkKind;
  lat: number;
  lng: number;
  zone: string;
  blurb: string;
};

export const CAMPUS_LANDMARKS: CampusLandmark[] = [
  {
    id: "engineering",
    name: "Engineering Building (former SEET)",
    kind: "School",
    lat: 7.30309,
    lng: 5.13524,
    zone: "Obanla Academic Core — Schools & Library",
    blurb: "Engineering schools; Albert Ilemobade Library sits beside it.",
  },
  {
    id: "saat",
    name: "SAAT — School of Agriculture & Agricultural Technology",
    kind: "School",
    lat: 7.30142,
    lng: 5.13565,
    zone: "Obanla Academic Core — Schools & Library",
    blurb: "Agriculture school building, Obanla academic core.",
  },
  {
    id: "set",
    name: "SET — School of Environmental Technology",
    kind: "School",
    lat: 7.29928,
    lng: 5.13646,
    zone: "Obanla Academic Core — Schools & Library",
    blurb: "Environmental Technology school building.",
  },
  {
    id: "sos",
    name: "School of Sciences (SOS)",
    kind: "School",
    lat: 7.30189,
    lng: 5.13423,
    zone: "Obanla Academic Core — Schools & Library",
    blurb: "Sciences school building, Obanla academic core.",
  },
  {
    id: "etf",
    name: "ETF Lecture Theatre",
    kind: "Lecture theatre",
    lat: 7.30244,
    lng: 5.13543,
    zone: "Lecture Theatres & Auditoria",
    blurb: "Lecture theatre in the Obanla academic core.",
  },
  {
    id: "abiola",
    name: "M.K.O. Abiola Hall",
    kind: "Hostel",
    lat: 7.30197,
    lng: 5.14258,
    zone: "Obanla Student Residential — Malu Road Halls",
    blurb: "Male hall on Malu Road, beside Aluta Market.",
  },
  {
    id: "jadesola",
    name: "Jadesola Akande Hall",
    kind: "Hostel",
    lat: 7.30174,
    lng: 5.14358,
    zone: "Obanla Student Residential — Malu Road Halls",
    blurb: "Female hall on Malu Road, beside Aluta Market.",
  },
  {
    id: "aluta",
    name: "Aluta Market",
    kind: "Student life",
    lat: 7.30259,
    lng: 5.14151,
    zone: "Student Life & Commercial — SUB / Aluta Market",
    blurb: "Student market off Malu Road, near the hostels.",
  },
  {
    id: "sub",
    name: "Student Union Building (SUB)",
    kind: "Student life",
    lat: 7.30424,
    lng: 5.13968,
    zone: "Student Life & Commercial — SUB / Aluta Market",
    blurb: "First building on entering through the North Gate.",
  },
  {
    id: "senate",
    name: "Senate Building",
    kind: "Administration",
    lat: 7.30193,
    lng: 5.13919,
    zone: "Senate & Administration — Obanla",
    blurb: "University administration, central Obanla near the roundabout.",
  },
  {
    id: "sports-complex",
    name: "FUTA Sports Complex",
    kind: "Sports",
    lat: 7.30552,
    lng: 5.13783,
    zone: "Sports Complex",
    blurb: "Main pitch, courts and gym, opposite the Obafemi Awolowo Auditorium.",
  },
  {
    id: "main-pitch",
    name: "FUTA Main Pitch",
    kind: "Sports",
    lat: 7.30545,
    lng: 5.1372,
    zone: "Sports Complex",
    blurb: "Stadium pitch with running track.",
  },
  {
    id: "mini-pitch",
    name: "FUTA Mini Pitch",
    kind: "Sports",
    lat: 7.30477,
    lng: 5.13805,
    zone: "Sports Complex",
    blurb: "Training pitch beside the Sports Complex.",
  },
  {
    id: "north-gate",
    name: "FUTA North Gate",
    kind: "Gate",
    lat: 7.30707,
    lng: 5.13978,
    zone: "North Gate & Obanla Entrance",
    blurb: "Main Obanla entrance, on the Akure–Owo Expressway (A122).",
  },
  {
    id: "campus-centre",
    name: "Obanla Campus Centre",
    kind: "Campus",
    lat: 7.3037,
    lng: 5.1388,
    zone: "Obanla Academic Core — Schools & Library",
    blurb: "Centre of the Obanla campus.",
  },
];

/** Rough distance in metres between two points (good enough for "nearest"). */
export function distanceMetres(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const r = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * r * Math.asin(Math.sqrt(a));
}

export function nearestLandmark(lat: number, lng: number): { landmark: CampusLandmark; metres: number } {
  let best = CAMPUS_LANDMARKS[0];
  let bestDist = distanceMetres(lat, lng, best.lat, best.lng);
  for (const landmark of CAMPUS_LANDMARKS) {
    const dist = distanceMetres(lat, lng, landmark.lat, landmark.lng);
    if (dist < bestDist) {
      best = landmark;
      bestDist = dist;
    }
  }
  return { landmark: best, metres: Math.round(bestDist) };
}

/**
 * Representative map point for a campus zone, so a zone search result has
 * somewhere to land. Zones with a landmark anchor to it; zones with no
 * verified landmark fall back to the campus centre.
 */
export function zoneAnchor(zoneName: string): { lat: number; lng: number } {
  const name = zoneName.toLowerCase();
  if (name.includes("north gate")) return { lat: 7.30707, lng: 5.13978 };
  if (name.includes("lecture")) return { lat: 7.30244, lng: 5.13543 };
  if (name.includes("senate")) return { lat: 7.30193, lng: 5.13919 };
  if (name.includes("residential")) return { lat: 7.30197, lng: 5.14258 };
  if (name.includes("sports")) return { lat: 7.30552, lng: 5.13783 };
  if (name.includes("student life")) return { lat: 7.30424, lng: 5.13968 };
  if (name.includes("academic core")) return { lat: 7.30309, lng: 5.13524 };
  return { lat: 7.3037, lng: 5.1388 };
}

/** Human-readable label for how a defect's pin was placed. */
export function locationSourceLabel(source: string | null | undefined): string {
  if (source === "gps") return "Exact location (GPS)";
  if (source === "map_pick") return "Approximate location";
  return "Approximate location";
}
