// Straight-line distance (BR-1).

export interface Point {
  lat: number;
  lon: number;
}

const earthRadiusKm = 6371;
const radians = (degrees: number): number => (degrees * Math.PI) / 180;
const degrees = (angle: number): number => (angle * 180) / Math.PI;

/** Haversine distance in km. Never round it before comparing or sorting. */
export function distanceKm(a: Point, b: Point): number {
  const h =
    Math.sin(radians(b.lat - a.lat) / 2) ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lon - a.lon) / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface Box {
  south: number;
  north: number;
  west: number;
  east: number;
}

/**
 * A box that holds every point within the distance, so that the database can use its index. It also
 * holds points that are too far away: check those with distanceKm.
 */
export function boxAround({ lat, lon }: Point, km: number): Box {
  // Slightly too large, so that rounding never leaves out a station on the edge.
  const angle = (km / earthRadiusKm) * (1 + 1e-9);
  const south = lat - degrees(angle);
  const north = lat + degrees(angle);
  const everyLongitude = { south, north, west: -180, east: 180 };
  if (south <= -90 || north >= 90) return everyLongitude;
  const width = degrees(Math.asin(Math.sin(angle) / Math.cos(radians(lat))));
  if (lon - width < -180 || lon + width > 180) return everyLongitude;
  return { south, north, west: lon - width, east: lon + width };
}
