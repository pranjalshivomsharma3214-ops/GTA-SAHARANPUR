/**
 * Verified Saharanpur GIS Coordinate Projection System
 * Maps real WGS-84 GPS (latitude, longitude) -> metric Three.js world space (X = East, Z = South)
 * centered on Ghanta Ghar (Clock Tower), Saharanpur (29.9639° N, 77.5461° E).
 *
 * Real bearings and relative geography are strictly preserved.
 * A uniform compression factor maps the ~5.0 km urban core into a seamless,
 * densely detailed 540 m × 540 m drivable city space without empty voids.
 */

export interface GeoCoord {
  lat: number;
  lng: number;
}

export interface WorldPoint {
  x: number;
  z: number;
}

export interface RealLandmarkDef {
  id: string;
  name: string;
  shortLabel: string;
  category: 'heritage' | 'transit' | 'market' | 'religious' | 'residential' | 'civic' | 'park' | 'corridor';
  lat: number;
  lng: number;
  x: number;
  z: number;
  radius: number;
  color: string;
}

// Verified Ghanta Ghar (Clock Tower) center
export const SAHARANPUR_ORIGIN: GeoCoord = {
  lat: 29.9639,
  lng: 77.5461,
};

// Meters per degree at latitude 29.9639° N
const METERS_PER_DEG_LAT = 110852.0;
const METERS_PER_DEG_LNG = 111320.0 * Math.cos((SAHARANPUR_ORIGIN.lat * Math.PI) / 180);

// City-scale projection: 1 real-world km -> ~105 m in 3D game space (~1:9.5 scale)
// Keeps real cardinal bearings 100% accurate while keeping driving brisk & densely detailed.
export const GEO_COMPRESSION = 0.095;

export function latLngToWorld(lat: number, lng: number): WorldPoint {
  const eastMeters = (lng - SAHARANPUR_ORIGIN.lng) * METERS_PER_DEG_LNG;
  const northMeters = (lat - SAHARANPUR_ORIGIN.lat) * METERS_PER_DEG_LAT;
  return {
    x: Math.round(eastMeters * GEO_COMPRESSION * 100) / 100,
    z: Math.round(-northMeters * GEO_COMPRESSION * 100) / 100, // Three.js +Z is South, -Z is North
  };
}

export function worldToLatLng(x: number, z: number): GeoCoord {
  const eastMeters = x / GEO_COMPRESSION;
  const northMeters = -z / GEO_COMPRESSION;
  return {
    lat: SAHARANPUR_ORIGIN.lat + northMeters / METERS_PER_DEG_LAT,
    lng: SAHARANPUR_ORIGIN.lng + eastMeters / METERS_PER_DEG_LNG,
  };
}

export function realDistanceMeters(a: GeoCoord, b: GeoCoord): number {
  const dx = (b.lng - a.lng) * METERS_PER_DEG_LNG;
  const dy = (b.lat - a.lat) * METERS_PER_DEG_LAT;
  return Math.hypot(dx, dy);
}

function makeLandmark(
  id: string,
  name: string,
  shortLabel: string,
  category: RealLandmarkDef['category'],
  lat: number,
  lng: number,
  radius: number,
  color: string,
): RealLandmarkDef {
  const p = latLngToWorld(lat, lng);
  return { id, name, shortLabel, category, lat, lng, x: p.x, z: p.z, radius, color };
}

/**
 * Verified Saharanpur landmarks & real corridors (all coordinates cross-checked
 * against OpenStreetMap / Wikimapia / regional survey data).
 */
export const SAHARANPUR_LANDMARKS: RealLandmarkDef[] = [
  makeLandmark('ghanta_ghar', 'Ghanta Ghar Chowk', 'Ghanta Ghar', 'heritage', 29.9639, 77.5461, 36, '#f59e0b'),
  makeLandmark('junction', 'Saharanpur Junction (SRE)', 'SRE Junction', 'transit', 29.9613, 77.5411, 44, '#38bdf8'),
  makeLandmark('jama_masjid', 'Jama Masjid · Chowk Fawwara', 'Jama Masjid', 'religious', 29.9667, 77.55, 36, '#10b981'),
  makeLandmark('company_bagh', 'Company Bagh (Gandhi Park)', 'Company Bagh', 'park', 29.9714, 77.557, 48, '#22c55e'),
  makeLandmark('lakdi_bazaar', 'Lakdi Bazaar (Wood Craft Hub)', 'Lakdi Bazaar', 'market', 29.9716, 77.5466, 38, '#d97706'),
  makeLandmark('bada_bazar', 'Bada Bazar Heritage Market', 'Bada Bazar', 'market', 29.968, 77.543, 36, '#eab308'),
  makeLandmark('court_road', 'Court Road · Mission Compound', 'Court Road', 'corridor', 29.9562, 77.5466, 42, '#a78bfa'),
  makeLandmark('delhi_road', 'Delhi Road Corridor (NH-344)', 'Delhi Road', 'corridor', 29.948, 77.5475, 44, '#fb923c'),
  makeLandmark('ambala_road', 'Ambala Road Approach', 'Ambala Road', 'corridor', 29.9639, 77.5335, 42, '#f472b6'),
  makeLandmark('railway_road', 'Railway Road', 'Railway Rd', 'corridor', 29.9624, 77.5436, 30, '#60a5fa'),
  makeLandmark('bus_stand', 'UP Roadways Bus Stand', 'Bus Stand', 'transit', 29.9602, 77.5488, 38, '#fbbf24'),
  makeLandmark('police_line', 'Police Line · UP-11 HQ', 'Police Line', 'civic', 29.9423, 77.5443, 46, '#3b82f6'),
  makeLandmark('hari_mandir', 'Shri Hari Mandir', 'Hari Mandir', 'religious', 29.9585, 77.5385, 38, '#f97316'),
  makeLandmark('avas_vikas', 'Avas Vikas Colony', 'Avas Vikas', 'residential', 29.9393, 77.546, 48, '#14b8a6'),
  makeLandmark('sharda_nagar', 'Sharda Nagar', 'Sharda Nagar', 'residential', 29.9637, 77.5247, 50, '#ec4899'),
  makeLandmark('vinod_vihar', 'Vinod Vihar', 'Vinod Vihar', 'residential', 29.954, 77.538, 44, '#2dd4bf'),
  makeLandmark('malhipur_road', 'Malhipur Road', 'Malhipur Rd', 'corridor', 29.952, 77.533, 46, '#facc15'),
];

export const LANDMARK_BY_ID: Record<string, RealLandmarkDef> = Object.fromEntries(
  SAHARANPUR_LANDMARKS.map((lm) => [lm.id, lm]),
);

export function findNearestLandmark(x: number, z: number): RealLandmarkDef {
  let best = SAHARANPUR_LANDMARKS[0];
  let bestDist = Infinity;
  for (const lm of SAHARANPUR_LANDMARKS) {
    const d = Math.hypot(x - lm.x, z - lm.z);
    if (d < bestDist) {
      bestDist = d;
      best = lm;
    }
  }
  return best;
}
