import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin";
import { Badge, Card, Empty, ErrorNote, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { Filters } from "@/components/filters";
import { naira, relative } from "@/lib/format";

export const metadata = { title: "Drivers" };

export default async function Drivers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  let query = supabase.from("v_drivers").select("*").order("submitted_at", { ascending: false, nullsFirst: false }).limit(200);
  if (sp.status) query = query.eq("status", sp.status);
  if (sp.online === "1") query = query.eq("is_online", true);
  if (sp.q) query = query.or(`full_name.ilike.%${sp.q}%,email.ilike.%${sp.q}%,phone.ilike.%${sp.q}%,plate_number.ilike.%${sp.q}%`);
  const { data, error } = await query;

  return (
    <>
      <PageHeader title="Drivers" subtitle="Review applications, verify documents and manage driver accounts." />
      <ErrorNote error={error} />
      <Card>
        <Suspense>
          <Filters search="Search name, email, phone or plate…" selects={[
            { name: "status", label: "Status", options: [["pending_review", "Pending review"], ["approved", "Approved"], ["rejected", "Rejected"], ["suspended", "Suspended"], ["incomplete", "Incomplete"]] },
            { name: "online", label: "Availability", options: [["1", "Online now"]] },
          ]} />
        </Suspense>
        {data?.length ? (
          <Table>
            <thead><tr><Th>Driver</Th><Th>Vehicle</Th><Th>Status</Th><Th>Availability</Th><Th className="text-right">Trips</Th><Th className="text-right">Net earnings</Th><Th>Rating</Th><Th>Submitted</Th></tr></thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.user_id} className="hover:bg-canvas/50">
                  <Td>
                    <Link href={`/drivers/${d.user_id}`} className="font-medium text-ink hover:text-brand-700">{d.full_name || "Unnamed"}</Link>
                    <div className="text-xs text-muted">{d.email}</div>
                  </Td>
                  <Td>{d.make ? <>{d.make} {d.model} <span className="text-muted">· {d.color}</span><div className="font-mono text-xs text-muted">{d.plate_number}</div></> : <span className="text-muted">—</span>}</Td>
                  <Td><StatusBadge status={d.status} />{d.account_status === "suspended" && d.status !== "suspended" && <span className="ml-1"><Badge tone="red">account suspended</Badge></span>}</Td>
                  <Td>{d.is_online ? <Badge tone="green">● Online</Badge> : <Badge>Offline</Badge>}</Td>
                  <Td className="tabular text-right">{d.completed_trips}</Td>
                  <Td className="tabular text-right">{naira(d.net_earnings_kobo)}</Td>
                  <Td className="tabular">★ {Number(d.rating_avg).toFixed(2)} <span className="text-xs text-muted">({d.rating_count})</span></Td>
                  <Td className="text-muted">{relative(d.submitted_at)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : <Empty title="No drivers match">Try a different filter or search term.</Empty>}
      </Card>
    </>
  );
}
