// Sends an Expo push notification for a row in public.notifications.
// Called by the database (pg_net trigger on INSERT) with { notification_id }.
// No shared secret is needed: the function only ever sends a notification
// that already exists, is less than 10 minutes old and hasn't been pushed,
// and marks it pushed first so it can never be delivered twice.
import { json } from "../_shared/http.ts";
import { serviceClient } from "../_shared/clients.ts";

// Time-critical alerts use the loud, high-priority "ride-requests" channel.
const URGENT = new Set(["ride_request", "driver_near", "driver_arrived", "driver_accepted"]);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const body = await req.json().catch(() => ({}));
  const id: string | undefined = body?.notification_id ?? body?.record?.id;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "notification_id required" }, 400);

  const admin = serviceClient();
  // Claim it atomically: only one caller can flip pushed_at from null.
  const { data: n } = await admin.from("notifications")
    .update({ pushed_at: new Date().toISOString() })
    .eq("id", id).is("pushed_at", null).gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString())
    .select("id, user_id, type, title, body, data").maybeSingle();
  if (!n) return json({ skipped: "unknown, old or already pushed" });

  const { data: setting } = await admin.from("app_settings").select("value").eq("key", "notifications").maybeSingle();
  if (setting?.value?.push_enabled === false) return json({ skipped: "push disabled in settings" });
  const { data: profile } = await admin.from("profiles").select("push_token").eq("id", n.user_id).single();
  const token = profile?.push_token;
  if (!token || !String(token).startsWith("ExponentPushToken")) return json({ skipped: "no push token" });

  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      to: token, title: n.title, body: n.body, sound: "default",
      data: { ...(n.data ?? {}), type: n.type, notification_id: n.id },
      priority: URGENT.has(n.type) ? "high" : "default",
      channelId: URGENT.has(n.type) ? "ride-requests" : "default",
    }),
  });
  return json({ sent: res.ok, status: res.status });
});
