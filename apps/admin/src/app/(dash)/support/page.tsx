import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin";
import { Badge, Card, CardHeader, Empty, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { Filters } from "@/components/filters";
import { RpcAction } from "@/components/rpc-action";
import { dateTime, naira, relative, shortId, titleCase } from "@/lib/format";

export const metadata = { title: "Support & disputes" };

export default async function Support({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  let q = supabase.from("v_tickets").select("*").order("created_at", { ascending: false }).limit(200);
  if (sp.status) q = q.eq("status", sp.status);
  if (sp.category) q = q.eq("category", sp.category);
  if (sp.ticket) q = q.eq("id", sp.ticket);
  const [{ data: tickets }, { data: disputes }] = await Promise.all([
    q, supabase.from("v_disputes").select("*").order("created_at", { ascending: false }).limit(100),
  ]);
  return (
    <>
      <PageHeader title="Support & disputes" subtitle="Help passengers and drivers, review trips and record decisions." />
      <Card>
        <CardHeader title="Disputes" subtitle="Fare and trip disputes. Decisions and refunds are recorded in the ledger and audit log." />
        {disputes?.length ? (
          <Table>
            <thead><tr><Th>Dispute</Th><Th>Raised by</Th><Th>Trip</Th><Th className="text-right">Trip fare</Th><Th>Status</Th><Th>Decision</Th><Th className="text-right">Actions</Th></tr></thead>
            <tbody>{disputes.map((d) => (
              <tr key={d.id}>
                <Td><p className="font-medium text-ink">{d.reason}</p><p className="max-w-[260px] text-xs text-muted">{d.description}</p><p className="text-xs text-muted">{relative(d.created_at)}</p></Td>
                <Td>{d.raised_by_name}</Td>
                <Td><Link className="font-mono text-xs text-brand-700" href={`/rides/${d.trip_id}`}>{shortId(d.trip_id)}</Link></Td>
                <Td className="tabular text-right">{naira(d.total_fare_kobo)}</Td>
                <Td><StatusBadge status={d.status} /></Td>
                <Td className="max-w-[220px] text-xs text-ink-2">{d.decision ?? "—"}{d.refund_kobo > 0 && <div className="text-brand-700">Refund {naira(d.refund_kobo)}</div>}</Td>
                <Td><div className="flex justify-end gap-2">
                  {d.status === "open" && <RpcAction fn="admin_decide_dispute" args={{ p_id: d.id, p_status: "under_review", p_refund_kobo: 0 }} label="Review" className="h-8 px-3 text-xs"
                    confirmTitle="Start review" fields={[{ name: "p_decision", label: "Internal note", required: true, placeholder: "Checking GPS trace…" }]} />}
                  {(d.status === "open" || d.status === "under_review") && <>
                    <RpcAction fn="admin_decide_dispute" args={{ p_id: d.id, p_status: "resolved", p_refund_method: "wallet" }} label="Resolve / refund to wallet" variant="primary" className="h-8 px-3 text-xs" confirmTitle="Resolve dispute"
                      confirmText="Enter 0 for no refund. A refund is credited instantly to the passenger's WAKA wallet."
                      fields={[{ name: "p_decision", label: "Decision (sent to the user)", type: "textarea", required: true }, { name: "p_refund_kobo", label: "Refund amount (₦)", type: "naira" }]} />
                    <RpcAction edge fn="payments-refund" args={{ dispute_id: d.id }} label="Refund to card" className="h-8 px-3 text-xs" confirmTitle="Refund to the original card via Paystack"
                      confirmText="Only for trips paid by card through Paystack. The passenger receives the money in 3–10 business days."
                      fields={[{ name: "decision", label: "Decision (sent to the user)", type: "textarea", required: true }, { name: "amount_kobo", label: "Refund amount (₦)", type: "naira", required: true }]} />
                    <RpcAction fn="admin_decide_dispute" args={{ p_id: d.id, p_status: "rejected", p_refund_kobo: 0 }} label="Reject" variant="ghost" className="h-8 px-3 text-xs" confirmTitle="Reject dispute"
                      fields={[{ name: "p_decision", label: "Explanation (sent to the user)", type: "textarea", required: true }]} />
                  </>}
                </div></Td>
              </tr>))}
            </tbody>
          </Table>
        ) : <Empty title="No disputes" />}
      </Card>
      <Card className="mt-6">
        <CardHeader title="Support tickets" />
        <Suspense><Filters selects={[
          { name: "status", label: "Status", options: [["open", "Open"], ["in_progress", "In progress"], ["resolved", "Resolved"], ["closed", "Closed"]] },
          { name: "category", label: "Category", options: [["general", "General"], ["payment", "Payment"], ["trip", "Trip"], ["safety", "Safety"], ["account", "Account"], ["driver_application", "Driver application"], ["report_user", "Reported user"]] },
        ]} /></Suspense>
        {tickets?.length ? (
          <Table>
            <thead><tr><Th>Ticket</Th><Th>From</Th><Th>Category</Th><Th>Priority</Th><Th>Status</Th><Th>Opened</Th><Th className="text-right">Actions</Th></tr></thead>
            <tbody>{tickets.map((t) => (
              <tr key={t.id}>
                <Td><p className="font-medium text-ink">{t.subject}</p><p className="max-w-[340px] text-xs text-muted">{t.message}</p>
                  {t.trip_id && <Link className="font-mono text-xs text-brand-700" href={`/rides/${t.trip_id}`}>Trip {shortId(t.trip_id)}</Link>}
                  {t.resolution && <p className="mt-1 text-xs text-brand-700">↳ {t.resolution}</p>}</Td>
                <Td>{t.user_name}<div className="text-xs text-muted">{t.user_email}</div></Td>
                <Td>{titleCase(t.category)}</Td>
                <Td>{t.priority === "urgent" ? <Badge tone="red">urgent</Badge> : t.priority === "high" ? <Badge tone="amber">high</Badge> : <Badge>{t.priority}</Badge>}</Td>
                <Td><StatusBadge status={t.status} /></Td>
                <Td className="text-muted">{dateTime(t.created_at)}</Td>
                <Td><div className="flex justify-end gap-2">
                  {t.status === "open" && <RpcAction fn="admin_update_ticket" args={{ p_id: t.id, p_status: "in_progress", p_assign_to_me: true }} label="Take" className="h-8 px-3 text-xs" />}
                  {t.status !== "resolved" && t.status !== "closed" && <RpcAction fn="admin_update_ticket" args={{ p_id: t.id, p_status: "resolved" }} label="Resolve" variant="primary" className="h-8 px-3 text-xs"
                    confirmTitle="Resolve ticket" fields={[{ name: "p_resolution", label: "Resolution (sent to the user)", type: "textarea", required: true }]} />}
                  {t.status === "resolved" && <RpcAction fn="admin_update_ticket" args={{ p_id: t.id, p_status: "closed" }} label="Close" variant="ghost" className="h-8 px-3 text-xs" />}
                </div></Td>
              </tr>))}
            </tbody>
          </Table>
        ) : <Empty title="No tickets" />}
      </Card>
    </>
  );
}
