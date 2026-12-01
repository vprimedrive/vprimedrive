import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { Badge, Card, CardHeader, Empty, PageHeader } from "@/components/ui";
import { RpcAction } from "@/components/rpc-action";
import { dateTime, titleCase } from "@/lib/format";

export const metadata = { title: "Notifications" };

function linkFor(n: { type: string; data: Record<string, string> }) {
  if (n.data?.driver_id) return `/drivers/${n.data.driver_id}`;
  if (n.data?.trip_id) return `/rides/${n.data.trip_id}`;
  if (n.data?.withdrawal_id) return "/withdrawals";
  if (n.data?.dispute_id || n.data?.ticket_id) return "/support";
  if (n.data?.payment_id) return "/finance?pstatus=failed";
  return null;
}

export default async function Notifications() {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(100);
  const unread = (data ?? []).filter((n) => !n.read_at).length;
  return (
    <>
      <PageHeader title="Notifications" subtitle="New driver registrations, disputes, failed payments, suspicious trips and withdrawal requests."
        actions={unread > 0 && <RpcAction fn="mark_notifications_read" args={{ p_ids: null }} label={`Mark all ${unread} as read`} />} />
      <Card>
        <CardHeader title={`${unread} unread`} />
        {data?.length ? (
          <ul className="divide-y divide-line">
            {data.map((n) => {
              const href = linkFor(n);
              return (
                <li key={n.id} className={`flex items-start gap-4 px-5 py-4 ${n.read_at ? "" : "bg-mint/40"}`}>
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? "bg-line" : "bg-brand"}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-ink">{n.title}</p>
                      <Badge tone={n.type === "suspicious_trip" || n.type === "payment_failed" || n.type === "safety_ticket" ? "red" : n.type === "driver_registration" ? "blue" : "neutral"}>{titleCase(n.type)}</Badge>
                    </div>
                    <p className="mt-0.5 text-sm text-ink-2">{n.body}</p>
                    <p className="mt-1 text-xs text-muted">{dateTime(n.created_at)}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {href && <Link href={href} className="rounded-xl px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-mint">Open</Link>}
                    {!n.read_at && <RpcAction fn="mark_notifications_read" args={{ p_ids: [n.id] }} label="Mark read" variant="ghost" className="h-8 px-3 text-xs" />}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <Empty title="You're all caught up" />}
      </Card>
    </>
  );
}
