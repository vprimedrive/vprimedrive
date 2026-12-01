"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DOCUMENT_LABEL, type DocumentType } from "@waka/core";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Button, Card, CardHeader, Input, Label, Select } from "@/components/ui";

type Settings = Record<string, any>;

function useSave() {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function call(fn: string, args: Record<string, unknown>, ok = "Saved") {
    setBusy(true);
    const { error } = await supabaseBrowser().rpc(fn, args);
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: ok });
    if (!error) router.refresh();
    return !error;
  }
  const note = msg && <p className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-mint text-brand-700" : "bg-red-50 text-red-700"}`}>{msg.text}</p>;
  return { call, busy, note };
}

export function AppSettingsForm({ settings }: { settings: Settings }) {
  const { call, busy, note } = useSave();
  const [sim, setSim] = useState<boolean>(settings.simulation_enabled === true);
  const [mode, setMode] = useState<string>(settings.payments_mode ?? "simulated");
  const [docs, setDocs] = useState<string[]>(settings.required_documents ?? []);
  const [support, setSupport] = useState<string>(settings.support_phone ?? "");
  const [sos, setSos] = useState<string>(settings.emergency_number ?? "112");
  const [push, setPush] = useState<boolean>(settings.notifications?.push_enabled ?? true);
  const [autoPay, setAutoPay] = useState<boolean>(settings.payouts?.auto_enabled ?? false);
  const [autoLimit, setAutoLimit] = useState<string>(String((settings.payouts?.auto_limit_kobo ?? 5000000) / 100));
  const [minTopup, setMinTopup] = useState<string>(String((settings.wallet?.min_topup_kobo ?? 10000) / 100));
  const [maxTopup, setMaxTopup] = useState<string>(String((settings.wallet?.max_topup_kobo ?? 50000000) / 100));
  const [minWithdraw, setMinWithdraw] = useState<string>(String((settings.wallet?.min_withdrawal_kobo ?? 100000) / 100));

  async function save() {
    const ok = (await call("admin_update_setting", { p_key: "simulation_enabled", p_value: sim }))
      && (await call("admin_update_setting", { p_key: "payments_mode", p_value: mode }))
      && (await call("admin_update_setting", { p_key: "required_documents", p_value: docs }))
      && (await call("admin_update_setting", { p_key: "support_phone", p_value: support }))
      && (await call("admin_update_setting", { p_key: "emergency_number", p_value: sos }))
      && (await call("admin_update_setting", { p_key: "payouts", p_value: { auto_enabled: autoPay, auto_limit_kobo: Math.round(Number(autoLimit) * 100) } }))
      && (await call("admin_update_setting", { p_key: "wallet", p_value: { min_topup_kobo: Math.round(Number(minTopup) * 100), max_topup_kobo: Math.round(Number(maxTopup) * 100), min_withdrawal_kobo: Math.round(Number(minWithdraw) * 100) } }))
      && (await call("admin_update_setting", { p_key: "notifications", p_value: { ...(settings.notifications ?? {}), push_enabled: push } }, "Settings saved"));
    return ok;
  }

  return (
    <Card>
      <CardHeader title="Application settings" subtitle="Changes are audit-logged" />
      <div className="space-y-6 p-5">
        <div className={`rounded-xl border p-4 ${sim ? "border-amber-200 bg-amber-50" : "border-line"}`}>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-[#06CF9C]" checked={sim} onChange={(e) => setSim(e.target.checked)} />
            <span><span className="font-medium text-ink">Developer simulation mode</span>
              <span className="block text-sm text-muted">Enables the in-app GPS simulator, demo driver controls and demo driver placement. <b>Turn off for production.</b></span></span>
          </label>
        </div>
        <label className="block">
          <Label hint="simulated = demo checkout; paystack = real Paystack checkout (test or live keys)">Payments mode</Label>
          <Select value={mode} onChange={(e) => setMode(e.target.value)} className="w-full">
            <option value="simulated">Simulated (demo only — no real money)</option>
            <option value="paystack">Paystack</option>
          </Select>
        </label>
        <div>
          <Label>Documents required from drivers</Label>
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(DOCUMENT_LABEL) as DocumentType[]).filter((d) => d !== "other").map((d) => (
              <label key={d} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                <input type="checkbox" className="accent-[#06CF9C]" checked={docs.includes(d)} onChange={(e) => setDocs(e.target.checked ? [...docs, d] : docs.filter((x) => x !== d))} />
                {DOCUMENT_LABEL[d]}
              </label>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block"><Label>Support phone</Label><Input value={support} onChange={(e) => setSupport(e.target.value)} /></label>
          <label className="block"><Label>Emergency number (SOS)</Label><Input value={sos} onChange={(e) => setSos(e.target.value)} /></label>
        </div>
        <div className="rounded-xl border border-line p-4">
          <p className="mb-3 font-medium text-ink">Wallet & payouts</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block"><Label>Min top-up (₦)</Label><Input type="number" value={minTopup} onChange={(e) => setMinTopup(e.target.value)} /></label>
            <label className="block"><Label>Max top-up (₦)</Label><Input type="number" value={maxTopup} onChange={(e) => setMaxTopup(e.target.value)} /></label>
            <label className="block"><Label>Min withdrawal (₦)</Label><Input type="number" value={minWithdraw} onChange={(e) => setMinWithdraw(e.target.value)} /></label>
          </div>
          <label className="mt-4 flex items-start gap-3">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-[#06CF9C]" checked={autoPay} onChange={(e) => setAutoPay(e.target.checked)} />
            <span><span className="font-medium text-ink">Automatic payouts</span>
              <span className="block text-sm text-muted">Withdrawals up to the limit are sent immediately via Paystack Transfers (instant demo payouts in simulated mode). Larger ones wait for finance approval.</span></span>
          </label>
          <label className="mt-3 block max-w-xs"><Label>Automatic payout limit (₦)</Label><Input type="number" value={autoLimit} onChange={(e) => setAutoLimit(e.target.value)} disabled={!autoPay} /></label>
        </div>
        <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#06CF9C]" checked={push} onChange={(e) => setPush(e.target.checked)} /> Send push notifications (Expo)</label>
        {note}
        <Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button>
      </div>
    </Card>
  );
}

export function ServiceAreas({ areas }: { areas: Array<Record<string, any>> }) {
  const { call, busy, note } = useSave();
  const blank = { id: null as string | null, name: "", city: "", center_lat: "", center_lng: "", radius_km: "25", is_active: true };
  const [edit, setEdit] = useState<typeof blank | null>(null);
  async function save() {
    if (!edit) return;
    const ok = await call("admin_upsert_service_area", { p_id: edit.id, p_name: edit.name, p_city: edit.city, p_lat: Number(edit.center_lat), p_lng: Number(edit.center_lng), p_radius_km: Number(edit.radius_km), p_active: edit.is_active }, "Service area saved");
    if (ok) setEdit(null);
  }
  return (
    <Card>
      <CardHeader title="Service areas" subtitle="Where WAKA operates. Each area can have its own fare configuration." action={<Button variant="outline" onClick={() => setEdit(blank)}>Add area</Button>} />
      <ul className="divide-y divide-line">
        {areas.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-3">
            <div><p className="font-medium text-ink">{a.name} {!a.is_active && <span className="text-xs text-muted">(inactive)</span>}</p>
              <p className="text-xs text-muted">{a.city} · {a.radius_km} km around {Number(a.center_lat).toFixed(3)}, {Number(a.center_lng).toFixed(3)}</p></div>
            <Button variant="ghost" onClick={() => setEdit({ ...a, center_lat: String(a.center_lat), center_lng: String(a.center_lng), radius_km: String(a.radius_km) } as typeof blank)}>Edit</Button>
          </li>
        ))}
      </ul>
      {edit && (
        <div className="space-y-3 border-t border-line bg-canvas/50 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label><Label>Name</Label><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label><Label>City</Label><Input value={edit.city} onChange={(e) => setEdit({ ...edit, city: e.target.value })} /></label>
            <label><Label>Centre latitude</Label><Input type="number" step="any" value={edit.center_lat} onChange={(e) => setEdit({ ...edit, center_lat: e.target.value })} /></label>
            <label><Label>Centre longitude</Label><Input type="number" step="any" value={edit.center_lng} onChange={(e) => setEdit({ ...edit, center_lng: e.target.value })} /></label>
            <label><Label>Radius (km)</Label><Input type="number" value={edit.radius_km} onChange={(e) => setEdit({ ...edit, radius_km: e.target.value })} /></label>
            <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" className="accent-[#06CF9C]" checked={edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> Active</label>
          </div>
          {note}
          <div className="flex gap-2"><Button onClick={save} disabled={busy || !edit.name || !edit.center_lat}>Save area</Button><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button></div>
        </div>
      )}
    </Card>
  );
}

export function AdminRoles({ admins, isSuper }: { admins: Array<Record<string, any>>; isSuper: boolean }) {
  const { call, busy, note } = useSave();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("support");
  async function add() {
    const { data: uid, error } = await supabaseBrowser().rpc("admin_find_user_by_email", { p_email: email });
    if (error || !uid) return alert(error?.message ?? "No user with that email. They must sign up first.");
    if (await call("admin_set_admin_role", { p_user_id: uid, p_role: role }, "Administrator added")) setEmail("");
  }
  return (
    <Card>
      <CardHeader title="Administrators & roles" subtitle="super_admin: everything · admin: operations & pricing · support: drivers, tickets, disputes · finance: money & payouts" />
      <ul className="divide-y divide-line">
        {admins.map((a) => (
          <li key={a.user_id} className="flex items-center justify-between gap-3 px-5 py-3">
            <div><p className="font-medium text-ink">{a.profiles?.full_name}</p><p className="text-xs text-muted">{a.profiles?.email}</p></div>
            {isSuper ? (
              <div className="flex items-center gap-2">
                <Select defaultValue={a.admin_role} onChange={(e) => call("admin_set_admin_role", { p_user_id: a.user_id, p_role: e.target.value }, "Role updated")}>
                  {["super_admin", "admin", "support", "finance"].map((r) => <option key={r} value={r}>{r}</option>)}
                </Select>
                <Button variant="ghost" onClick={() => confirm("Remove admin access?") && call("admin_set_admin_role", { p_user_id: a.user_id, p_role: null }, "Access removed")}>Remove</Button>
              </div>
            ) : <span className="text-sm capitalize text-muted">{a.admin_role.replace("_", " ")}</span>}
          </li>
        ))}
      </ul>
      {isSuper && (
        <div className="flex flex-wrap items-end gap-2 border-t border-line p-5">
          <label className="min-w-[220px] flex-1"><Label>Add administrator by email</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" /></label>
          <Select value={role} onChange={(e) => setRole(e.target.value)}>{["admin", "support", "finance", "super_admin"].map((r) => <option key={r}>{r}</option>)}</Select>
          <Button onClick={add} disabled={busy || !email}>Add</Button>
          <div className="w-full">{note}</div>
        </div>
      )}
    </Card>
  );
}
