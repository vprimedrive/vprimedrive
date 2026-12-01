import { redirect } from "next/navigation";
import { createClient } from "./supabase-server";

/** Server-side guard for every dashboard page. RLS enforces it again in the DB. */
export async function requireAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: ctx } = await supabase.rpc("get_my_context");
  if (!ctx?.is_admin) redirect("/login?denied=1");
  const { data: adminRow } = await supabase.from("admin_users").select("admin_role").eq("user_id", user.id).single();
  return { supabase, user, ctx, adminRole: (adminRow?.admin_role ?? "admin") as string };
}
