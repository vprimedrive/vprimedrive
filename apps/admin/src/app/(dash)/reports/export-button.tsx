"use client";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Button } from "@/components/ui";

/** Exports the ledger as CSV (amounts in Naira). */
export function ExportButton({ days }: { days: number }) {
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const { data, error } = await supabaseBrowser().from("v_transactions").select("created_at,type,direction,amount_kobo,user_name,description,trip_id,payment_id")
      .gte("created_at", since).order("created_at");
    setBusy(false);
    if (error || !data) return alert(error?.message ?? "Export failed");
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["date", "type", "direction", "amount_ngn", "account", "description", "trip_id", "payment_id"],
      ...data.map((r) => [r.created_at, r.type, r.direction, (r.amount_kobo / 100).toFixed(2), r.user_name ?? "VPrime platform", r.description, r.trip_id, r.payment_id])];
    const blob = new Blob([rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `vprime-ledger-${days}d.csv`;
    a.click();
  }
  return <Button variant="outline" onClick={run} disabled={busy}>{busy ? "Exporting…" : "Export ledger (CSV)"}</Button>;
}
