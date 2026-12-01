"use client";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import { useEffect } from "react";

export interface MapMarker { id: string; lat: number; lng: number; kind: "driver" | "busy" | "pickup" | "dropoff" | "point"; label?: string; detail?: string }

const colors: Record<MapMarker["kind"], string> = { driver: "#06CF9C", busy: "#111614", pickup: "#3E7BFA", dropoff: "#E5484D", point: "#06CF9C" };
function icon(kind: MapMarker["kind"]) {
  const c = colors[kind];
  const size = kind === "point" ? 8 : 18;
  const html = kind === "driver" || kind === "busy"
    ? `<div style="width:22px;height:22px;border-radius:999px;background:${c};border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.25);display:grid;place-items:center;color:#fff;font:700 10px Inter">${kind === "busy" ? "●" : ""}</div>`
    : `<div style="width:${size}px;height:${size}px;border-radius:999px;background:${c};border:${kind === "point" ? 0 : 3}px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.25)"></div>`;
  return L.divIcon({ html, className: "", iconSize: [22, 22], iconAnchor: [11, 11] });
}

function Fit({ points }: { points: Array<[number, number]> }) {
  const map = useMap();
  const key = points.length;
  useEffect(() => {
    if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 15 });
    else if (points.length === 1) map.setView(points[0], 14);
    // Only refit when the number of objects changes, not on every position tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

export default function MapView({ markers, lines = [], height = 520 }: { markers: MapMarker[]; lines?: Array<{ id: string; points: Array<[number, number]>; color?: string; dashed?: boolean }>; height?: number }) {
  const pts: Array<[number, number]> = markers.filter((m) => m.kind !== "point").map((m) => [m.lat, m.lng]);
  return (
    <MapContainer center={[6.5244, 3.3792]} zoom={11} style={{ height, width: "100%" }} scrollWheelZoom>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <Fit points={pts.length ? pts : lines.flatMap((l) => l.points)} />
      {lines.map((l) => <Polyline key={l.id} positions={l.points} pathOptions={{ color: l.color ?? "#06CF9C", weight: 4, opacity: 0.85, dashArray: l.dashed ? "6 8" : undefined }} />)}
      {markers.map((m) => (
        <Marker key={m.id} position={[m.lat, m.lng]} icon={icon(m.kind)}>
          {m.label && <Popup><b>{m.label}</b>{m.detail && <div style={{ marginTop: 4 }}>{m.detail}</div>}</Popup>}
        </Marker>
      ))}
    </MapContainer>
  );
}
