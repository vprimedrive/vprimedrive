import { formatNaira } from "@vprime/core";
export { formatNaira, formatDuration, formatDistance } from "@vprime/core";

export const naira = (kobo: number | string | null | undefined) => formatNaira(Number(kobo ?? 0));

export function dateTime(v: string | null | undefined) {
  if (!v) return "—";
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(v));
}

export function dateOnly(v: string | null | undefined) {
  if (!v) return "—";
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(v));
}

export function relative(v: string | null | undefined) {
  if (!v) return "—";
  const s = Math.round((Date.now() - new Date(v).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export const shortId = (id: string | null | undefined) => (id ? id.slice(0, 8).toUpperCase() : "—");
export const titleCase = (s: string | null | undefined) => (s ? s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "—");
