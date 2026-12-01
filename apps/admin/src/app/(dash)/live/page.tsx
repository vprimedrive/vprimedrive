import { requireAdmin } from "@/lib/admin";
import { PageHeader } from "@/components/ui";
import { LiveBoard } from "./live-board";

export const metadata = { title: "Live trips" };

export default async function LivePage() {
  const { supabase } = await requireAdmin();
  const [t, d] = await Promise.all([
    supabase.from("v_trips").select("*").in("status", ["accepted", "arrived", "in_progress"]).order("accepted_at", { ascending: false }),
    supabase.from("v_drivers").select("user_id,full_name,lat,lng,plate_number,make,model,location_updated_at").eq("is_online", true).eq("status", "approved"),
  ]);
  return (
    <>
      <PageHeader title="Live trip monitoring" subtitle="Every active ride and available driver, in real time." />
      <LiveBoard initialTrips={t.data ?? []} initialDrivers={d.data ?? []} />
    </>
  );
}
