import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { AdminRoles, AppSettingsForm, ServiceAreas } from "./settings-forms";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { supabase, adminRole } = await requireAdmin();
  const [{ data: rows }, { data: areas }, { data: admins }] = await Promise.all([
    supabase.from("app_settings").select("*"),
    supabase.from("service_areas").select("*").order("name"),
    supabase.from("admin_users").select("user_id, admin_role, profiles!admin_users_user_id_fkey(full_name,email)").order("created_at"),
  ]);
  const settings = Object.fromEntries((rows ?? []).map((r) => [r.key, r.value]));
  return (
    <>
      <PageHeader title="Admin settings" subtitle="Application behaviour, service areas, notification channels and administrator access." />
      <div className="grid gap-6 xl:grid-cols-2">
        <AppSettingsForm settings={settings} />
        <div className="space-y-6">
          <Card>
            <CardHeader title="Fares & commission" />
            <p className="p-5 text-sm text-ink-2">Pricing, commission, waiting time, grace periods and GPS thresholds live in <Link className="font-medium text-brand-700" href="/fares">Fare configuration</Link>, versioned per service area.</p>
          </Card>
          <ServiceAreas areas={areas ?? []} />
          <AdminRoles admins={(admins ?? []) as never} isSuper={adminRole === "super_admin"} />
        </div>
      </div>
    </>
  );
}
