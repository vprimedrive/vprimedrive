import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin";
import { Card, Empty, ErrorNote, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { Filters } from "@/components/filters";
import { RpcAction } from "@/components/rpc-action";
import { dateTime, naira } from "@/lib/format";

export const metadata = { title: "Withdrawals" };

export default async function Withdrawals({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  let q = supabase.from("v_withdrawals").select("*").order("created_at", { ascending: false }).limit(200);
  if (sp.status) q = q.eq("status", sp.status);
  const { data, error } = await q;
  return (
    <>
      <PageHeader title="Withdrawal management" subtitle="Small withdrawals are paid automatically. Approve larger ones, then send them via Paystack Transfers or record a manual bank transfer. Rejected or failed payouts return the money to the driver's wallet." />
      <ErrorNote error={error} />
      <Card>
        <Suspense><Filters selects={[{ name: "status", label: "Status", options: [["pending", "Pending"], ["approved", "Approved"], ["processing", "Processing"], ["paid", "Paid"], ["failed", "Failed"], ["rejected", "Rejected"]] }]} /></Suspense>
        {data?.length ? (
          <Table>
            <thead><tr><Th>Driver</Th><Th>Bank account</Th><Th className="text-right">Amount</Th><Th>Status</Th><Th>Requested</Th><Th>Processed</Th><Th className="text-right">Actions</Th></tr></thead>
            <tbody>{data.map((w) => (
              <tr key={w.id}>
                <Td className="font-medium text-ink">{w.driver_name}<div className="text-xs font-normal text-muted">{w.driver_phone}</div></Td>
                <Td>{w.bank_name}<div className="font-mono text-xs text-muted">{w.account_number} · {w.account_name}</div></Td>
                <Td className="tabular text-right font-semibold">{naira(w.amount_kobo)}</Td>
                <Td><StatusBadge status={w.status} /><div className="text-xs text-muted capitalize">{w.provider}</div>{w.failure_reason && <div className="text-xs text-danger">{w.failure_reason}</div>}{w.payout_reference && <div className="font-mono text-xs text-muted">{w.payout_reference}</div>}{w.admin_note && <div className="text-xs text-muted">{w.admin_note}</div>}</Td>
                <Td className="text-muted">{dateTime(w.created_at)}</Td>
                <Td className="text-muted">{dateTime(w.processed_at)}</Td>
                <Td><div className="flex justify-end gap-2">
                  {w.status === "pending" && <RpcAction fn="admin_process_withdrawal" args={{ p_id: w.id, p_action: "approve" }} label="Approve" variant="primary" className="h-8 px-3 text-xs" confirmTitle="Approve withdrawal?" confirmText={`${naira(w.amount_kobo)} to ${w.bank_name} ${w.account_number}`} />}
                  {(w.status === "pending" || w.status === "approved") && <RpcAction edge fn="payouts-process" args={{ withdrawal_id: w.id }} label="Pay via Paystack" variant="dark" className="h-8 px-3 text-xs"
                    confirmTitle="Send payout with Paystack Transfers?" confirmText={`${naira(w.amount_kobo)} to ${w.account_name}, ${w.bank_name} ${w.account_number}. Requires payments mode = Paystack and a funded Paystack balance.`} />}
                  {(w.status === "pending" || w.status === "approved" || w.status === "processing") && <>
                    <RpcAction fn="admin_process_withdrawal" args={{ p_id: w.id, p_action: "mark_paid" }} label="Mark paid" className="h-8 px-3 text-xs" confirmTitle="Record payout"
                      confirmText="Send the transfer from your bank or Paystack Transfers first, then record its reference here." fields={[{ name: "p_reference", label: "Transfer reference", required: true }, { name: "p_note", label: "Note" }]} />
                    {w.status !== "processing" && <RpcAction fn="admin_process_withdrawal" args={{ p_id: w.id, p_action: "reject" }} label="Reject" variant="ghost" className="h-8 px-3 text-xs" confirmTitle="Reject withdrawal" fields={[{ name: "p_note", label: "Reason (sent to driver)", type: "textarea", required: true }]} />}
                  </>}
                </div></Td>
              </tr>))}
            </tbody>
          </Table>
        ) : <Empty title="No withdrawal requests" />}
      </Card>
    </>
  );
}
