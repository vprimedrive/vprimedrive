"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { computeFareBreakdown, fareConfigFromRow, formatNaira } from "@vprime/core";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Button, Card, CardHeader, Input, Label, Textarea } from "@/components/ui";

type Row = Record<string, any>;
interface FieldDef { key: string; label: string; unit: "naira" | "pct" | "sec" | "mps" | "m" | "km" | "int"; hint?: string; min?: number }

const PRICING: FieldDef[] = [
  { key: "rate_per_minute_kobo", label: "Rate per active driving minute", unit: "naira", hint: "Prorated per second", min: 0.01 },
  { key: "base_fare_kobo", label: "Base fare", unit: "naira" },
  { key: "booking_fee_kobo", label: "Booking fee", unit: "naira", hint: "Kept by platform" },
  { key: "minimum_fare_kobo", label: "Minimum trip fare", unit: "naira" },
  { key: "commission_bps", label: "Platform commission", unit: "pct" },
  { key: "waiting_rate_per_minute_kobo", label: "Waiting-time rate (per minute)", unit: "naira", hint: "At pickup, after free period" },
  { key: "free_waiting_seconds", label: "Free waiting period", unit: "sec" },
  { key: "cancellation_fee_kobo", label: "Cancellation fee", unit: "naira", hint: "Passenger cancels after driver arrives" },
];
const METER: FieldDef[] = [
  { key: "stationary_grace_seconds", label: "Stationary grace period", unit: "sec", hint: "Stops shorter than this keep the meter running" },
  { key: "movement_speed_threshold_mps", label: "Movement speed threshold", unit: "mps", hint: "1.4 m/s ≈ 5 km/h" },
  { key: "max_gps_accuracy_m", label: "Max GPS inaccuracy accepted", unit: "m" },
  { key: "max_plausible_speed_mps", label: "Max plausible speed", unit: "mps", hint: "Faster jumps are rejected & flagged" },
  { key: "max_gps_gap_seconds", label: "Max GPS gap", unit: "sec" },
];
const MATCHING: FieldDef[] = [
  { key: "search_radius_km", label: "Driver search radius", unit: "km" },
  { key: "offer_timeout_seconds", label: "Ride request expiry", unit: "sec" },
  { key: "offer_batch_size", label: "Drivers offered at once", unit: "int", min: 1 },
];

const toDisplay = (f: FieldDef, v: number) => (f.unit === "naira" ? v / 100 : f.unit === "pct" ? v / 100 : v);
const toStored = (f: FieldDef, v: number) => (f.unit === "naira" ? Math.round(v * 100) : f.unit === "pct" ? Math.round(v * 100) : f.unit === "int" || f.unit === "sec" ? Math.round(v) : v);
const unitLabel = { naira: "₦", pct: "%", sec: "s", mps: "m/s", m: "m", km: "km", int: "" } as const;

export function FareEditor({ active, areaId, areaName }: { active: Row; areaId: string | null; areaName: string }) {
  const router = useRouter();
  const all = [...PRICING, ...METER, ...MATCHING];
  const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries(all.map((f) => [f.key, String(toDisplay(f, Number(active[f.key] ?? 0)))])));
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const draft = useMemo(() => {
    const row: Row = { ...active };
    for (const f of all) row[f.key] = toStored(f, Number(form[f.key] || 0));
    return row;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, active]);
  const changed = all.filter((f) => Number(draft[f.key]) !== Number(active[f.key]));
  // An area without its own pricing starts as a copy of the platform default.
  const forking = (active.service_area_id ?? null) !== areaId;
  const cfgNow = fareConfigFromRow(active);
  const cfgNew = fareConfigFromRow(draft);
  const samples = [1, 5, 10, 15, 20, 30, 60];

  async function publish() {
    if (!changed.length && !forking) return;
    if (Number(form.rate_per_minute_kobo) <= 0) { setMsg({ ok: false, text: "Rate per minute must be greater than ₦0." }); return; }
    if (!confirm(`Publish new pricing for ${areaName}? It applies to NEW ride requests only; trips in progress keep their original pricing.`)) return;
    setBusy(true);
    const payload = Object.fromEntries((forking ? all : changed).map((f) => [f.key, draft[f.key]]));
    const { error } = await supabaseBrowser().rpc("admin_publish_fare_configuration", { p: { ...payload, notes: notes || null }, p_service_area_id: areaId });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Published. New requests will use this pricing immediately." });
    if (!error) { setNotes(""); router.refresh(); }
  }

  const section = (title: string, fields: FieldDef[]) => (
    <div>
      <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">{title}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          const dirty = Number(draft[f.key]) !== Number(active[f.key]);
          return (
            <label key={f.key} className="block">
              <Label hint={f.hint}>{f.label}</Label>
              <div className={`flex items-center rounded-xl border bg-white ${dirty ? "border-brand ring-2 ring-brand/15" : "border-line"}`}>
                {f.unit === "naira" && <span className="pl-3 text-sm text-muted">₦</span>}
                <Input type="number" step="any" min={f.min ?? 0} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className="border-0 focus:ring-0" />
                {f.unit !== "naira" && <span className="pr-3 text-sm text-muted">{unitLabel[f.unit]}</span>}
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <Card className="xl:col-span-3">
        <CardHeader title={`Edit pricing — ${areaName}`} subtitle={`Current: version ${active.version}. Publishing creates version ${Number(active.version) + 1}.`} />
        <div className="space-y-8 p-5">
          {section("Pricing", PRICING)}
          {section("GPS meter rules", METER)}
          {section("Matching", MATCHING)}
          <label className="block"><Label>Change note (for the audit log)</Label><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Fuel price adjustment" /></label>
        </div>
      </Card>
      <div className="space-y-6 xl:col-span-2">
        <Card className="sticky top-6">
          <CardHeader title="Pricing preview" subtitle="Calculated with the same engine the server uses" />
          <div className="p-5">
            <div className="rounded-2xl bg-ink p-5 text-white">
              <p className="text-xs uppercase tracking-wider text-white/50">Rate per active minute</p>
              <p className="mt-1 text-4xl font-semibold tabular-nums text-brand">{formatNaira(cfgNew.ratePerMinuteKobo)}</p>
              <p className="mt-1 text-xs text-white/60">{formatNaira(Math.round(cfgNew.ratePerMinuteKobo / 60))} per second · was {formatNaira(cfgNow.ratePerMinuteKobo)}</p>
            </div>
            <table className="mt-4 w-full text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="py-1.5 font-medium">Active driving</th><th className="py-1.5 text-right font-medium">Now</th><th className="py-1.5 text-right font-medium">New</th><th className="py-1.5 text-right font-medium">Driver gets</th></tr></thead>
              <tbody>{samples.map((m) => {
                const a = computeFareBreakdown({ activeMs: m * 60000 }, cfgNow);
                const b = computeFareBreakdown({ activeMs: m * 60000 }, cfgNew);
                return (
                  <tr key={m} className="border-t border-line">
                    <td className="py-2">{m} min</td>
                    <td className="tabular py-2 text-right text-muted">{formatNaira(a.totalKobo)}</td>
                    <td className={`tabular py-2 text-right font-semibold ${b.totalKobo !== a.totalKobo ? "text-brand-700" : "text-ink"}`}>{formatNaira(b.totalKobo)}</td>
                    <td className="tabular py-2 text-right text-ink-2">{formatNaira(b.driverEarningKobo)}</td>
                  </tr>);
              })}</tbody>
            </table>
            {changed.length > 0 && <p className="mt-4 text-xs text-ink-2"><b>{changed.length} change{changed.length > 1 ? "s" : ""}:</b> {changed.map((f) => f.label).join(", ")}</p>}
            {msg && <p className={`mt-3 rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-mint text-brand-700" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
            <div className="mt-4 flex gap-2">
              <Button onClick={publish} disabled={busy || (!changed.length && !forking)} className="flex-1">{busy ? "Publishing…" : forking ? "Create area pricing" : "Publish new pricing"}</Button>
              <Button variant="ghost" onClick={() => setForm(Object.fromEntries(all.map((f) => [f.key, String(toDisplay(f, Number(active[f.key] ?? 0)))])))} disabled={!changed.length}>Reset</Button>
            </div>
            <p className="mt-3 text-xs text-muted">Applies to new requests only. Active trips keep the pricing captured when they were booked.</p>
          </div>
        </Card>
      </div>
    </div>
  );
}
