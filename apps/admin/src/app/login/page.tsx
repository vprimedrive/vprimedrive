"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Button, Input, Label } from "@/components/ui";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const sb = supabaseBrowser();
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) { setError(error.message); setBusy(false); return; }
    const { data: ctx } = await sb.rpc("get_my_context");
    if (!ctx?.is_admin) {
      await sb.auth.signOut();
      setError("This account does not have administrator access.");
      setBusy(false);
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-ink p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-white p-1"><img src="/logo-mark.png" alt="WAKA" className="h-full w-full object-contain" /></div>
          <span className="text-lg font-semibold">WAKA</span>
        </div>
        <div>
          <p className="text-4xl font-semibold leading-tight tracking-tight">Move smarter.<br /><span className="text-brand">Pay fairly.</span></p>
          <p className="mt-4 max-w-md text-white/60">Run the network: verify drivers, watch live trips, tune the GPS fare meter and keep every naira accounted for.</p>
        </div>
        <div className="absolute -bottom-32 -right-32 h-96 w-96 rounded-full border-[48px] border-brand/10" />
        <p className="text-xs text-white/40">Authorised personnel only. All actions are audit-logged.</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm">
          <img src="/logo.png" alt="WAKA" className="mb-8 h-20 w-auto lg:hidden" />
          <h1 className="text-2xl font-semibold tracking-tight">Admin sign in</h1>
          <p className="mt-1 text-sm text-muted">Use an account with an administrator role.</p>
          {!configured && (
            <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in apps/admin/.env.local.</p>
          )}
          <div className="mt-6 space-y-4">
            <label className="block"><Label>Email</Label><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@waka.test" /></label>
            <label className="block"><Label>Password</Label><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          </div>
          {error && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <Button type="submit" className="mt-6 h-11 w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
          <p className="mt-6 rounded-xl bg-mint p-3 text-xs text-brand-700">Demo: admin@waka.test / WAKA123!</p>
        </form>
      </section>
    </main>
  );
}
