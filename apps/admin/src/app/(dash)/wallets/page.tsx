import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin";
import { Badge, Card, CardHeader, Empty, ErrorNote, PageHeader, Stat, StatusBadge, Table, Td, Th } from "@/components/ui";
import { Filters } from "@/components/filters";
import { RpcAction } from "@/components/rpc-action";
import { dateTime, naira, relative, titleCase } from "@/lib/format";

export const metadata = { title: "Wallets" };

export default async function Wallets({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  let q = supabase.from("v_wallets").select("*").order("balance_kobo", { ascending: false }).limit(200);
  if (sp.q) q = q.or(`full_name.ilike.%${sp.q}%,email.ilike.%${sp.q}%,phone.ilike.%${sp.q}%`);
  if (sp.kind === "drivers") q = q.eq("is_driver", true);
  if (sp.kind === "passengers") q = q.eq("is_driver", false);
  const [{ data: stats }, { data: wallets, error }, { data: entries }, { data: topups }] = await Promise.all([
    supabase.rpc("admin_wallet_stats"), q,
    supabase.from("v_wallet_entries").select("*").order("created_at", { ascending: false }).limit(40),
    supabase.from("wallet_topups").select("*, profiles(full_name)").order("created_at", { ascending: false }).limit(20),
  ]);
  const s = stats ?? {};
  return (
    <>
      <PageHeader title="Wallets" subtitle="Passengers fund wallets with Paystack and pay rides from them; drivers' shares are credited here and withdrawn to their banks." />
      <ErrorNote error={error} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 xl:grid-cols-6">
        <Stat label="Money held in wallets" value={naira(s.total_wallet_balance_kobo)} hint="Owed to users" accent />
        <Stat label="Of which drivers" value={naira(s.driver_wallet_balance_kobo)} hint="Unwithdrawn earnings" />
        <Stat label="Total funded" value={naira(s.topups_kobo)} hint={`${s.topups_count ?? 0} top-ups`} />
        <Stat label="Rides paid from wallet" value={naira(s.wallet_ride_payments_kobo)} />
        <Stat label="Payouts in progress" value={s.processing_payouts ?? 0} />
        <Stat label="Failed payouts" value={s.failed_payouts ?? 0} hint="Funds returned to wallets" />
      </div>
      <Card className="mt-6">
        <CardHeader title="Balances" />
        <Suspense><Filters search="Search name, email or phone…" selects={[{ name: "kind", label: "Users", options: [["drivers", "Drivers"], ["passengers", "Passengers only"]] }]} /></Suspense>
        {wallets?.length ? (
          <Table>
            <thead><tr><Th>User</Th><Th>Type</Th><Th className="text-right">Balance</Th><Th>Last activity</Th><Th className="text-right">Actions</Th></tr></thead>
            <tbody>{wallets.map((w) => (
              <tr key={w.user_id}>
                <Td><Link href={w.is_driver ? `/drivers/${w.user_id}` : `/passengers/${w.user_id}`} className="font-medium text-ink hover:text-brand-700">{w.full_name || "Unnamed"}</Link><div className="text-xs text-muted">{w.email}</div></Td>
                <Td>{w.is_driver ? <Badge tone="blue">driver</Badge> : <Badge>passenger</Badge>}{w.account_status === "suspended" && <span className="ml-1"><Badge tone="red">suspended</Badge></span>}</Td>
                <Td className="tabular text-right font-semibold">{naira(w.balance_kobo)}</Td>
                <Td className="text-muted">{relative(w.last_activity_at)}</Td>
                <Td><div className="flex justify-end">
                  <RpcAction fn="admin_adjust_wallet" args={{ p_user_id: w.user_id }} label="Adjust" className="h-8 px-3 text-xs" confirmTitle={`Adjust ${w.full_name}'s wallet`}
                    confirmText="Positive amounts credit, negative amounts debit. Every adjustment is audit-logged and the user is notified."
                    fields={[{ name: "p_amount_kobo", label: "Amount (₦, use − to debit)", type: "naira", required: true }, { name: "p_reason", label: "Reason", type: "textarea", required: true }]} />
                </div></Td>
              </tr>))}
            </tbody>
          </Table>
        ) : <Empty title="No wallets match" />}
      </Card>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Recent wallet activity" />
          {entries?.length ? <Table><thead><tr><Th>When</Th><Th>User</Th><Th>Type</Th><Th className="text-right">Amount</Th><Th className="text-right">Balance after</Th></tr></thead>
            <tbody>{entries.map((e) => <tr key={e.id}><Td className="whitespace-nowrap text-muted">{dateTime(e.created_at)}</Td><Td>{e.user_name}<div className="max-w-[220px] truncate text-xs text-muted">{e.description}</div></Td>
              <Td><Badge>{titleCase(e.entry_type)}</Badge></Td>
              <Td className={`tabular text-right font-medium ${e.amount_kobo > 0 ? "text-brand-700" : ""}`}>{e.amount_kobo > 0 ? "+" : "−"}{naira(Math.abs(e.amount_kobo))}</Td>
              <Td className="tabular text-right text-muted">{naira(e.balance_after_kobo)}</Td></tr>)}</tbody></Table>
            : <Empty title="No activity" />}
        </Card>
        <Card>
          <CardHeader title="Recent top-ups" />
          {topups?.length ? <Table><thead><tr><Th>Reference</Th><Th>User</Th><Th>Status</Th><Th className="text-right">Amount</Th><Th>When</Th></tr></thead>
            <tbody>{topups.map((t: any) => <tr key={t.id}><Td className="font-mono text-xs">{t.reference}<div className="text-muted">{t.provider}{t.channel ? ` · ${t.channel}` : ""}</div></Td><Td>{t.profiles?.full_name}</Td>
              <Td><StatusBadge status={t.status} />{t.failure_reason && <div className="text-xs text-danger">{t.failure_reason}</div>}</Td><Td className="tabular text-right">{naira(t.amount_kobo)}</Td><Td className="text-muted">{relative(t.created_at)}</Td></tr>)}</tbody></Table>
            : <Empty title="No top-ups yet" />}
        </Card>
      </div>
    </>
  );
}
