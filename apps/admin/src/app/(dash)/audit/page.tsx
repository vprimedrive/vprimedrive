import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin";
import { Card, Empty, PageHeader, Table, Td, Th, Badge } from "@/components/ui";
import { Filters } from "@/components/filters";
import { dateTime } from "@/lib/format";

export const metadata = { title: "Audit log" };

function Diff({ before, after }: { before: unknown; after: unknown }) {
  if (!before && !after) return <span className="text-muted">—</span>;
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  if (typeof a !== "object" || Array.isArray(a) || a === null) return <code className="text-xs">{JSON.stringify(before)} → {JSON.stringify(after)}</code>;
  const keys = Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b?.[k]) && !["id", "created_at", "is_active", "created_by"].includes(k));
  return (
    <div className="space-y-0.5 text-xs">
      {keys.slice(0, 8).map((k) => (
        <div key={k}><span className="font-medium text-ink">{k}</span>: <span className="text-muted line-through">{JSON.stringify(b?.[k] ?? null)}</span> → <span className="text-brand-700">{JSON.stringify(a[k])}</span></div>
      ))}
    </div>
  );
}

export default async function Audit({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  let q = supabase.from("v_audit_logs").select("*").order("created_at", { ascending: false }).limit(300);
  if (sp.entity) q = q.eq("entity_type", sp.entity);
  if (sp.q) q = q.or(`action.ilike.%${sp.q}%,actor_name.ilike.%${sp.q}%,entity_id.ilike.%${sp.q}%`);
  const { data } = await q;
  return (
    <>
      <PageHeader title="Audit log" subtitle="Immutable record of every administrative action, with before and after values." />
      <Card>
        <Suspense><Filters search="Search action, admin or entity id…" selects={[{ name: "entity", label: "Entity", options: [["fare_configuration", "Fare configuration"], ["driver_profile", "Driver"], ["driver_document", "Document"], ["profile", "Account"], ["withdrawal_request", "Withdrawal"], ["dispute", "Dispute"], ["support_ticket", "Ticket"], ["trip", "Trip"], ["app_setting", "Setting"], ["service_area", "Service area"]] }]} /></Suspense>
        {data?.length ? (
          <Table>
            <thead><tr><Th>When</Th><Th>Admin</Th><Th>Action</Th><Th>Entity</Th><Th>Change</Th></tr></thead>
            <tbody>{data.map((a) => (
              <tr key={a.id}>
                <Td className="whitespace-nowrap text-muted">{dateTime(a.created_at)}</Td>
                <Td>{a.actor_name ?? "System"}<div className="text-xs text-muted">{a.actor_email}</div></Td>
                <Td><Badge tone="dark">{a.action}</Badge></Td>
                <Td className="text-xs">{a.entity_type}<div className="font-mono text-muted">{a.entity_id?.slice(0, 13)}</div></Td>
                <Td><Diff before={a.before} after={a.after} /></Td>
              </tr>))}
            </tbody>
          </Table>
        ) : <Empty title="No audit entries" />}
      </Card>
    </>
  );
}
