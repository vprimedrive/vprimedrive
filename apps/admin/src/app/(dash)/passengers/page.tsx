import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin";
import { Badge, Card, Empty, ErrorNote, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { Filters } from "@/components/filters";
import { dateOnly, naira } from "@/lib/format";

export const metadata = { title: "Passengers" };

export default async function Passengers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  let q = supabase.from("v_passengers").select("*").order("created_at", { ascending: false }).limit(200);
  if (sp.status) q = q.eq("account_status", sp.status);
  if (sp.q) q = q.or(`full_name.ilike.%${sp.q}%,email.ilike.%${sp.q}%,phone.ilike.%${sp.q}%`);
  const { data, error } = await q;
  return (
    <>
      <PageHeader title="Passengers" subtitle="Everyone who rides with VPrime Drive." />
      <ErrorNote error={error} />
      <Card>
        <Suspense><Filters search="Search name, email or phone…" selects={[{ name: "status", label: "Account", options: [["active", "Active"], ["suspended", "Suspended"]] }]} /></Suspense>
        {data?.length ? (
          <Table>
            <thead><tr><Th>Passenger</Th><Th>Phone</Th><Th>Account</Th><Th className="text-right">Trips</Th><Th className="text-right">Total spent</Th><Th>Rating</Th><Th>Joined</Th></tr></thead>
            <tbody>{data.map((p) => (
              <tr key={p.id} className="hover:bg-canvas/50">
                <Td><Link href={`/passengers/${p.id}`} className="font-medium text-ink hover:text-brand-700">{p.full_name || "Unnamed"}</Link>
                  <div className="text-xs text-muted">{p.email}</div></Td>
                <Td>{p.phone ?? "—"}</Td>
                <Td><StatusBadge status={p.account_status} />{p.is_driver && <span className="ml-1"><Badge tone="blue">also driver</Badge></span>}</Td>
                <Td className="tabular text-right">{p.completed_trips}<span className="text-muted">/{p.trip_count}</span></Td>
                <Td className="tabular text-right">{naira(p.total_spent_kobo)}</Td>
                <Td className="tabular">★ {Number(p.rating_avg ?? 5).toFixed(2)}</Td>
                <Td className="text-muted">{dateOnly(p.created_at)}</Td>
              </tr>))}
            </tbody>
          </Table>
        ) : <Empty title="No passengers found" />}
      </Card>
    </>
  );
}
