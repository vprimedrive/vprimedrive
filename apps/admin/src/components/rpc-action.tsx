"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Button, Input, Label, Textarea } from "./ui";

interface Field {
  name: string;
  label: string;
  type?: "text" | "textarea" | "number" | "naira";
  required?: boolean;
  placeholder?: string;
}

/**
 * Button that calls a Supabase RPC, with an optional confirmation dialog that
 * can collect extra arguments (e.g. a rejection reason). Every admin action
 * in the dashboard goes through this, so nothing is a dead button.
 */
export function RpcAction(props: {
  fn: string;
  /** Call a Supabase Edge Function (POST body = args) instead of a database RPC. */
  edge?: boolean;
  args: Record<string, unknown>;
  label: ReactNode;
  variant?: "primary" | "dark" | "outline" | "danger" | "ghost";
  confirmTitle?: string;
  confirmText?: ReactNode;
  fields?: Field[];
  className?: string;
  onDone?: (data: unknown) => void;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsDialog = Boolean(props.confirmTitle || props.fields?.length);

  async function run() {
    setBusy(true);
    setError(null);
    const extra: Record<string, unknown> = {};
    for (const f of props.fields ?? []) {
      const v = values[f.name]?.trim() ?? "";
      if (f.required && !v) {
        setError(`${f.label} is required`);
        setBusy(false);
        return;
      }
      extra[f.name] = f.type === "number" ? Number(v || 0) : f.type === "naira" ? Math.round(Number(v || 0) * 100) : v || null;
    }
    const sb = supabaseBrowser();
    let data: unknown = null;
    let message: string | null = null;
    if (props.edge) {
      // Payment actions are served by the single `payments` edge function.
      const r = await sb.functions.invoke(props.fn.startsWith("payment") || props.fn.startsWith("payout") || props.fn === "wallet-topup" ? `payments/${props.fn}` : props.fn, { body: { ...props.args, ...extra } });
      data = r.data;
      if (r.error) {
        message = r.error.message;
        try { const ctx = (r.error as { context?: Response }).context; if (ctx?.json) message = (await ctx.json()).error ?? message; } catch {}
      }
    } else {
      const r = await sb.rpc(props.fn, { ...props.args, ...extra });
      data = r.data;
      if (r.error) message = r.error.message;
    }
    setBusy(false);
    if (message) {
      setError(message);
      return;
    }
    dialog.current?.close();
    setValues({});
    props.onDone?.(data);
    router.refresh();
  }

  return (
    <>
      <Button variant={props.variant ?? "outline"} className={props.className} disabled={busy}
        onClick={() => (needsDialog ? dialog.current?.showModal() : run())}>
        {busy && !needsDialog ? "Working…" : props.label}
      </Button>
      {!needsDialog && error && <span className="text-xs text-danger">{error}</span>}
      {needsDialog && (
        <dialog ref={dialog} className="m-auto w-full max-w-md rounded-2xl border border-line p-0 shadow-2xl backdrop:bg-ink/40">
          <form method="dialog" onSubmit={(e) => { e.preventDefault(); run(); }} className="p-6">
            <h3 className="text-lg font-semibold text-ink">{props.confirmTitle ?? "Confirm"}</h3>
            {props.confirmText && <div className="mt-2 text-sm text-muted">{props.confirmText}</div>}
            <div className="mt-4 space-y-3">
              {props.fields?.map((f) => (
                <label key={f.name} className="block">
                  <Label>{f.label}{f.required ? " *" : ""}</Label>
                  {f.type === "textarea" ? (
                    <Textarea rows={3} placeholder={f.placeholder} value={values[f.name] ?? ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
                  ) : (
                    <Input type={f.type === "number" || f.type === "naira" ? "number" : "text"} step="any" placeholder={f.placeholder}
                      value={values[f.name] ?? ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
                  )}
                </label>
              ))}
            </div>
            {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>Cancel</Button>
              <Button type="submit" variant={props.variant === "danger" ? "danger" : "primary"} disabled={busy}>{busy ? "Working…" : "Confirm"}</Button>
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}
