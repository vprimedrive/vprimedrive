export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6371008.8;

/** Great-circle distance in metres. Mirrors public.haversine_m() in SQL. */
export function haversineM(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Move `distanceM` metres from `from` along `bearingDeg`. */
export function offsetPoint(from: LatLng, bearingDeg: number, distanceM: number): LatLng {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const δ = distanceM / EARTH_RADIUS_M;
  const θ = toRad(bearingDeg);
  const φ1 = toRad(from.lat);
  const λ1 = toRad(from.lng);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { lat: toDeg(φ2), lng: toDeg(λ2) };
}

export function bearingDeg(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const φ1 = toRad(a.lat);
  const φ2 = toRad(b.lat);
  const Δλ = toRad(b.lng - a.lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Interpolate a point a fraction `t` (0..1) of the way along a polyline. */
export function pointAlongPath(path: LatLng[], distanceM: number): { point: LatLng; done: boolean; heading: number } {
  if (path.length === 0) throw new Error("empty path");
  if (path.length === 1) return { point: path[0], done: true, heading: 0 };
  let remaining = Math.max(0, distanceM);
  for (let i = 0; i < path.length - 1; i++) {
    const seg = haversineM(path[i], path[i + 1]);
    const heading = bearingDeg(path[i], path[i + 1]);
    if (remaining <= seg) {
      const f = seg === 0 ? 0 : remaining / seg;
      return {
        point: {
          lat: path[i].lat + (path[i + 1].lat - path[i].lat) * f,
          lng: path[i].lng + (path[i + 1].lng - path[i].lng) * f,
        },
        done: false,
        heading,
      };
    }
    remaining -= seg;
  }
  const last = path[path.length - 1];
  return { point: last, done: true, heading: bearingDeg(path[path.length - 2], last) };
}

export function pathLengthM(path: LatLng[]): number {
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) total += haversineM(path[i], path[i + 1]);
  return total;
}

/** Decode a Google encoded polyline. */
export function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    for (const which of [0, 1]) {
      let result = 0;
      let shift = 0;
      let b: number;
      do {
        b = encoded.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20 && index < encoded.length + 1);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += delta;
      else lng += delta;
    }
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}
