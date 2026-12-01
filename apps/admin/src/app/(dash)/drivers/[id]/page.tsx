import Link from "next/link";
import { notFound } from "next/navigation";
import { DOCUMENT_LABEL, type DocumentType } from "@vprime/core";
import { requireAdmin } from "@/lib/admin";
import { Badge, Card, CardHeader, Empty, KV, PageHeader, Stat, StatusBadge, Table, Td, Th } from "@/components/ui";
import { RpcAction } from "@/components/rpc-action";
import { dateOnly, dateTime, naira, shortId, titleCase } from "@/lib/format";

export const metadata = { title: "Driver verification" };

export default async function DriverDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireAdmin();
  const [{ data: d }, { data: docs }, { data: trips }, { data: wallet }, { data: checklist }] = await Promise.all([
    supabase.from("v_drivers").select("*").eq("user_id", id).maybeSingle(),
    supabase.from("driver_documents").select("*").eq("driver_id", id).order("created_at"),
    supabase.from("v_trips").select("id,status,pickup_address,dropoff_address,total_fare_kobo,driver_earning_kobo,created_at,passenger_name,is_flagged")
      .eq("driver_id", id).order("created_at", { ascending: false }).limit(20),
    supabase.rpc("driver_wallet", { uid: id }),
    supabase.rpc("driver_application_checklist", { uid: id }),
  ]);
  if (!d) notFound();

  // Private documents: short-lived signed URLs, visible to admins only (storage RLS).
  const signed = new Map<string, string>();
  if (docs?.length) {
    const { data: urls } = await supabase.storage.from("driver-documents").createSignedUrls(docs.map((x) => x.storage_path), 600);
    urls?.forEach((u) => { if (u.signedUrl && u.path) signed.set(u.path, u.signedUrl); });
  }
  const missing: string[] = checklist?.missing ?? [];

  return (
    <>
      <PageHeader
        title={d.full_name || "Driver"}
        subtitle={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={d.status} /> {d.is_online && <Badge tone="green">● Online</Badge>} <span>{d.email} · {d.phone ?? "no phone"}</span></span>}
        actions={<>
          {(d.status === "pending_review" || d.status === "rejected") && (
            <RpcAction fn="admin_review_driver" args={{ p_driver_id: id, p_action: "approve" }} label="Approve driver" variant="primary"
              confirmTitle="Approve this driver?" confirmText="They will be able to go online and accept rides. Pending documents will be marked approved." />
          )}
          {(d.status === "pending_review" || d.status === "approved") && (
            <RpcAction fn="admin_review_driver" args={{ p_driver_id: id, p_action: "reject" }} label="Reject" variant="outline"
              confirmTitle="Reject application" fields={[{ name: "p_reason", label: "Reason shown to the driver", type: "textarea", required: true }]} />
          )}
          {d.status === "approved" && (
            <RpcAction fn="admin_review_driver" args={{ p_driver_id: id, p_action: "suspend" }} label="Suspend" variant="danger"
              confirmTitle="Suspend driver" confirmText="They will be taken offline immediately." fields={[{ name: "p_reason", label: "Reason", type: "textarea", required: true }]} />
          )}
          {d.status === "suspended" && (
            <RpcAction fn="admin_review_driver" args={{ p_driver_id: id, p_action: "reactivate" }} label="Reactivate" variant="primary" confirmTitle="Reactivate this driver?" />
          )}
        </>}
      />
      {d.rejection_reason && <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"><b>Last decision note:</b> {d.rejection_reason}</div>}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Completed trips" value={wallet?.completed_trips ?? 0} />
        <Stat label="Net earnings (all time)" value={naira(wallet?.all_time?.net)} accent />
        <Stat label="Available balance" value={naira(wallet?.available_kobo)} />
        <Stat label="Paid out" value={naira(wallet?.paid_out_kobo)} hint={`${naira(wallet?.pending_payout_kobo)} pending`} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Personal & licence" />
          <div className="p-5">
            <KV items={[
              ["Full name", d.full_name], ["Phone", d.phone], ["Email", d.email], ["Residential address", d.residential_address],
              ["Government ID", d.government_id_type ? `${d.government_id_type} · ${d.government_id_number}` : null],
              ["Licence number", d.license_number],
              ["Licence expiry", d.license_expiry ? <span className={new Date(d.license_expiry) < new Date() ? "font-medium text-danger" : ""}>{dateOnly(d.license_expiry)}</span> : null],
              ["Submitted", dateTime(d.submitted_at)], ["Approved", dateTime(d.approved_at)], ["Joined", dateOnly(d.joined_at)],
            ]} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Vehicle" />
          <div className="p-5">
            {d.make ? <KV items={[["Make & model", `${d.make} ${d.model}`], ["Year", d.year], ["Colour", d.color], ["Registration", <span key="p" className="font-mono">{d.plate_number}</span>], ["Category", titleCase(d.category)]]} />
              : <Empty title="No vehicle added" />}
            {missing.length > 0 && (
              <div className="mt-5 rounded-xl bg-canvas p-3 text-xs text-ink-2">
                <p className="mb-1 font-semibold">Missing from application</p>
                {missing.map((m) => <div key={m}>• {titleCase(m.replace("document:", "document: "))}</div>)}
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Documents" subtitle="Private. Links expire after 10 minutes." />
        {docs?.length ? (
          <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
            {docs.map((doc) => (
              <div key={doc.id} className="rounded-xl border border-line p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-ink">{DOCUMENT_LABEL[doc.document_type as DocumentType] ?? doc.document_type}</p>
                    <p className="text-xs text-muted">Uploaded {dateOnly(doc.created_at)}{doc.expires_at ? ` · expires ${dateOnly(doc.expires_at)}` : ""}</p>
                  </div>
                  <StatusBadge status={doc.status} />
                </div>
                {signed.get(doc.storage_path)
                  ? <a href={signed.get(doc.storage_path)} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-medium text-brand-700">Open document ↗</a>
                  : <p className="mt-3 text-xs text-muted">File not in storage (seeded demo record)</p>}
                {doc.review_note && <p className="mt-2 text-xs text-ink-2">Note: {doc.review_note}</p>}
                <div className="mt-3 flex gap-2">
                  {doc.status !== "approved" && <RpcAction fn="admin_review_document" args={{ p_document_id: doc.id, p_status: "approved" }} label="Approve" className="h-8 px-3 text-xs" />}
                  {doc.status !== "rejected" && <RpcAction fn="admin_review_document" args={{ p_document_id: doc.id, p_status: "rejected" }} label="Reject" className="h-8 px-3 text-xs"
                    confirmTitle="Reject document" fields={[{ name: "p_note", label: "What needs fixing?", type: "textarea", required: true }]} />}
                </div>
              </div>
            ))}
          </div>
        ) : <Empty title="No documents uploaded" />}
      </Card>

      <Card className="mt-6">
        <CardHeader title="Trip history" subtitle="Most recent 20 trips" />
        {trips?.length ? (
          <Table>
            <thead><tr><Th>Trip</Th><Th>Passenger</Th><Th>Route</Th><Th>Status</Th><Th className="text-right">Fare</Th><Th className="text-right">Driver net</Th><Th>Date</Th></tr></thead>
            <tbody>{trips.map((t) => (
              <tr key={t.id}>
                <Td><Link className="font-mono text-xs text-brand-700" href={`/rides/${t.id}`}>{shortId(t.id)}</Link>{t.is_flagged && <span className="ml-1"><Badge tone="red">flagged</Badge></span>}</Td>
                <Td>{t.passenger_name}</Td>
                <Td className="max-w-[260px] truncate text-muted">{t.pickup_address} → {t.dropoff_address}</Td>
                <Td><StatusBadge status={t.status} /></Td>
                <Td className="tabular text-right">{t.total_fare_kobo != null ? naira(t.total_fare_kobo) : "—"}</Td>
                <Td className="tabular text-right">{t.driver_earning_kobo != null ? naira(t.driver_earning_kobo) : "—"}</Td>
                <Td className="text-muted">{dateTime(t.created_at)}</Td>
              </tr>))}
            </tbody>
          </Table>
        ) : <Empty title="No trips yet" />}
      </Card>
      <p className="mt-4 text-xs text-muted"><Link href="/drivers" className="text-brand-700">← All drivers</Link></p>
    </>
  );
}
