"use client";
import dynamic from "next/dynamic";
export type { MapMarker } from "./map-view";
// Leaflet touches `window`, so it is only ever rendered in the browser.
export const MapView = dynamic(() => import("./map-view"), { ssr: false, loading: () => <div className="grid h-[520px] place-items-center rounded-2xl bg-canvas text-sm text-muted">Loading map…</div> });
