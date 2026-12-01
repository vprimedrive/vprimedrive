import { Sidebar } from "@/components/sidebar";
import { requireAdmin } from "@/lib/admin";

export const dynamic = "force-dynamic";

export default async function DashLayout({ children }: { children: React.ReactNode }) {
  const { ctx, adminRole } = await requireAdmin();
  return (
    <div className="min-h-screen">
      <Sidebar name={ctx.profile.full_name || ctx.profile.email} role={adminRole} unread={ctx.unread_notifications ?? 0} />
      <main className="lg:pl-64">
        <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-8 sm:py-8">
          {ctx.simulation_enabled && (
            <div className="mb-6 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              Demonstration mode: GPS and payment simulation are enabled ({ctx.payments_mode} payments). Disable in Settings before launch.
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
