import { decodePolyline, haversineM, syntheticRoute, type LatLng } from "@waka/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { TripView } from "@/hooks/use-trip";
import { getRoute } from "@/lib/maps";

/** Drop the part of a route the car has already passed, so the line starts at the car. */
function trimToCar(path: LatLng[], car: LatLng): LatLng[] {
  if (path.length < 2) return path;
  let best = 0, bestD = Infinity;
  for (let i = 0; i < path.length; i++) { const d = haversineM(path[i], car); if (d < bestD) { bestD = d; best = i; } }
  return [car, ...path.slice(Math.min(best + 1, path.length - 1))];
}
const lengthM = (p: LatLng[]) => p.reduce((s, x, i) => (i ? s + haversineM(p[i - 1], x) : 0), 0);

export interface LiveRoute {
  /** Road ahead: car → pickup while picking up, car → destination during the ride. */
  route: LatLng[];
  /** Where the car has been during this ride. */
  trail: LatLng[];
  remainingM: number | null;
  etaS: number | null;
  /** "pickup" or "destination". */
  target: "pickup" | "destination" | null;
  roadRoute: boolean;
}

/**
 * Live, road-following route for the trip map. Re-fetches the road route from the car's current position
 * every ~200 m (not on every GPS tick), and trims the line behind the car between fetches.
 */
export function useLiveRoute(v?: TripView): LiveRoute {
  const t = v?.trip;
  const car = v?.driver_location ?? null;
  const status = t?.status as string | undefined;
  const toPickup = status === "accepted" || status === "arrived";
  const riding = status === "in_progress";
  const target = toPickup ? { lat: t!.pickup_lat, lng: t!.pickup_lng } : riding ? { lat: t!.dropoff_lat, lng: t!.dropoff_lng } : null;
  const bucket = car ? `${(car.lat / 0.002).toFixed(0)},${(car.lng / 0.002).toFixed(0)}` : "none";

  const road = useQuery({
    queryKey: ["live-route", t?.id, status, bucket],
    enabled: Boolean(t && target && car && status !== "arrived"),
    queryFn: () => getRoute(car!, target!),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

  // Trail of the car during the ride.
  const [trail, setTrail] = useState<LatLng[]>([]);
  const last = useRef<LatLng | null>(null);
  useEffect(() => { setTrail([]); last.current = null; }, [t?.id]);
  useEffect(() => {
    if (!riding || !car) return;
    if (!last.current || haversineM(last.current, car) > 5) {
      last.current = { lat: car.lat, lng: car.lng };
      setTrail((tr) => [...tr, { lat: car.lat, lng: car.lng }].slice(-2000));
    }
  }, [riding, car?.lat, car?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!t || !target) return { route: [], trail, remainingM: null, etaS: null, target: null, roadRoute: false };
  const tgt = toPickup ? "pickup" : "destination";
  if (status === "arrived") return { route: [], trail, remainingM: 0, etaS: 0, target: tgt, roadRoute: true };

  let route: LatLng[];
  let roadRoute = false;
  if (car && road.data && !road.data.simulated) { route = trimToCar(road.data.path, car); roadRoute = true; }
  else if (riding && t.route_polyline) { const p = decodePolyline(t.route_polyline); route = car ? trimToCar(p, car) : p; roadRoute = true; }
  else route = car ? [car, target] : syntheticRoute({ lat: t.pickup_lat, lng: t.pickup_lng }, target);
  if (route.length > 1) route = [...route.slice(0, -1), target];

  const remainingM = Math.round(lengthM(route));
  const speed = road.data && road.data.durationS > 0 ? road.data.distanceM / road.data.durationS : 6.9; // m/s from the road route, else ~25 km/h
  return { route, trail, remainingM, etaS: Math.round(remainingM / Math.max(speed, 2)), target: tgt, roadRoute };
}
