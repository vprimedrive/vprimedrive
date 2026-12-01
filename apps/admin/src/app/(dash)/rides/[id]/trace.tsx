"use client";
import { MapView, type MapMarker } from "@/components/map";

interface P { lat: number; lng: number; is_valid: boolean; is_moving: boolean | null; recorded_at: string }

export function TripTrace({ points, pickup, dropoff }: { points: P[]; pickup: [number, number]; dropoff: [number, number] }) {
  const valid = points.filter((p) => p.is_valid);
  // Split into runs so moving and stationary segments get different colours.
  const lines: Array<{ id: string; points: Array<[number, number]>; color: string }> = [];
  let run: Array<[number, number]> = [];
  let moving: boolean | null = null;
  valid.forEach((p, i) => {
    const m = Boolean(p.is_moving);
    if (moving !== null && m !== moving) { lines.push({ id: `r${i}`, points: run, color: moving ? "#06CF9C" : "#9AA5A0" }); run = run.slice(-1); }
    moving = m;
    run.push([p.lat, p.lng]);
  });
  if (run.length) lines.push({ id: "last", points: run, color: moving ? "#06CF9C" : "#9AA5A0" });
  const markers: MapMarker[] = [
    { id: "pickup", lat: pickup[0], lng: pickup[1], kind: "pickup", label: "Pickup" },
    { id: "dropoff", lat: dropoff[0], lng: dropoff[1], kind: "dropoff", label: "Destination" },
    ...points.filter((p) => !p.is_valid).map((p) => ({ id: p.recorded_at, lat: p.lat, lng: p.lng, kind: "dropoff" as const, label: "Rejected fix" })),
  ];
  return <MapView markers={markers} lines={lines} height={420} />;
}
