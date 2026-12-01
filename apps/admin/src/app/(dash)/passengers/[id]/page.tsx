import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { Card, CardHeader, Empty, KV, PageHeader, Stat, StatusBadge, Table, Td, Th } from "@/components/ui";
import { RpcAction } from "@/components/rpc-action";
import { dateOnly, dateTime, naira, shortId, titleCase } from "@/lib/format";

export const metadata = { title: "Passenger" };

export default async function PassengerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireAdmin();
  const [{ data: p }, { data: trips }, { data: payments }, { data: tickets }, { data: places }] = await Promise.all([
    supabase.from("v_passengers").select("*").eq("id", id).maybeSingle(),
    supabase.from("v_trips").select("id,status,pickup_address,dropoff_address,total_fare_kobo,created_at,driver_name").eq("passenger_id", id).order("created_at", { ascending: false }).limit(25),
    supabase.from("payments").select("*").eq("passenger_id", id).order("created_at", { ascending: false }).limit(25),
    supabase.from("support_tickets").select("*").eq("user_id", id).order("created_at", { ascending: false }),
    supabase.from("saved_places").select("*").eq("user_id", id),
  ]);
  if (!p) notFound();
  return (
    <>
      <PageHeader title={p.full_name || "Passenger"} subtitle={<span className="flex items-center gap-2"><StatusBadge status={p.account_status} /> {p.email}</span>}
        actions={p.account_status === "active"
          ? <RpcAction fn="admin_set_account_status" args={{ p_user_id: id, p_status: "suspended" }} label="Suspend account" variant="danger"
              confirmTitle="Suspend this account?" confirmText="They will be unable to request rides. Any open request is cancelled."
              fields={[{ name: "p_reason", label: "Reason (shared with the user)", type: "textarea", required: true }]} />
          : <RpcAction fn="admin_set_account_status" args={{ p_user_id: id, p_status: "active" }} label="Reactivate account" variant="primary" confirmTitle="Reactivate this account?" />} />
      {p.suspension_reason && p.account_status === "suspended" && <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Suspended: {p.suspension_reason}</div>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Trips" value={p.trip_count} hint={`${p.completed_trips} completed`} />
        <Stat label="Total spent" value={naira(p.total_spent_kobo)} accent />
        <Stat label="Rating from drivers" value={`★ ${Number(p.rating_avg ?? 5).toFixed(2)}`} hint={`${p.rating_count ?? 0} ratings`} />
        <Stat label="Support tickets" value={tickets?.length ?? 0} />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card><CardHeader title="Profile" /><div className="p-5"><KV items={[["Phone", p.phone], ["Email", p.email], ["Joined", dateOnly(p.created_at)], ["Driver too?", p.is_driver ? <Link className="text-brand-700" href={`/drivers/${id}`}>View driver profile</Link> : "No"]]} />
          <p className="mb-2 mt-5 text-xs font-medium uppercase tracking-wide text-muted">Saved places</p>
          {places?.length ? places.map((s) => <p key={s.id} className="text-sm"><b>{s.label}</b> <span className="text-muted">· {s.address}</span></p>) : <p className="text-sm text-muted">None</p>}
        </div></Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Booking history" />
          {trips?.length ? <Table><thead><tr><Th>Trip</Th><Th>Driver</Th><Th>Route</Th><Th>Status</Th><Th className="text-right">Fare</Th><Th>Date</Th></tr></thead>
            <tbody>{trips.map((t) => <tr key={t.id}><Td><Link className="font-mono text-xs text-brand-700" href={`/rides/${t.id}`}>{shortId(t.id)}</Link></Td><Td>{t.driver_name}</Td>
              <Td className="max-w-[240px] truncate text-muted">{t.pickup_address} → {t.dropoff_address}</Td><Td><StatusBadge status={t.status} /></Td>
              <Td className="tabular text-right">{t.total_fare_kobo != null ? naira(t.total_fare_kobo) : "—"}</Td><Td className="text-muted">{dateTime(t.created_at)}</Td></tr>)}</tbody></Table>
            : <Empty title="No trips yet" />}
        </Card>
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card><CardHeader title="Payment history" />
          {payments?.length ? <Table><thead><tr><Th>Reference</Th><Th>Purpose</Th><Th>Status</Th><Th className="text-right">Amount</Th><Th>Date</Th></tr></thead>
            <tbody>{payments.map((x) => <tr key={x.id}><Td className="font-mono text-xs">{x.reference}</Td><Td>{titleCase(x.purpose)}</Td><Td><StatusBadge status={x.status} /></Td>
              <Td className="tabular text-right">{naira(x.amount_kobo)}</Td><Td className="text-muted">{dateTime(x.paid_at ?? x.created_at)}</Td></tr>)}</tbody></Table>
            : <Empty title="No payments" />}
        </Card>
        <Card><CardHeader title="Support tickets & reports" />
          {tickets?.length ? <Table><thead><tr><Th>Subject</Th><Th>Category</Th><Th>Status</Th><Th>Opened</Th></tr></thead>
            <tbody>{tickets.map((t) => <tr key={t.id}><Td><Link className="text-brand-700" href={`/support?ticket=${t.id}`}>{t.subject}</Link></Td><Td>{titleCase(t.category)}</Td><Td><StatusBadge status={t.status} /></Td><Td className="text-muted">{dateOnly(t.created_at)}</Td></tr>)}</tbody></Table>
            : <Empty title="No tickets" />}
        </Card>
      </div>
    </>
  );
}
