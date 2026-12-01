// Database Webhook target: Supabase Dashboard → Database → Webhooks →
// on INSERT into public.notifications → POST to this function with header
// x-webhook-secret: <PUSH_WEBHOOK_SECRET>. Sends an Expo push notification.
import { json } from "../_shared/http.ts";
import { serviceClient } from "../_shared/clients.ts";

Deno.serve(async (req) => {
  const expected = Deno.env.get("PUSH_WEBHOOK_SECRET");
  if (!expected || req.headers.get("x-webhook-secret") !== expected) return json({ error: "unauthorised" }, 401);
  const payload = await req.json();
  const n = payload?.record;
  if (!n?.user_id) return json({ ignored: true });

  const admin = serviceClient();
  const { data: profile } = await admin.from("profiles").select("push_token").eq("id", n.user_id).single();
  const token = profile?.push_token;
  if (!token || !String(token).startsWith("ExponentPushToken")) return json({ skipped: "no push token" });

  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json",
      ...(Deno.env.get("EXPO_ACCESS_TOKEN") ? { Authorization: `Bearer ${Deno.env.get("EXPO_ACCESS_TOKEN")}` } : {}) },
    body: JSON.stringify({ to: token, title: n.title, body: n.body, data: { ...n.data, type: n.type, notification_id: n.id }, sound: "default",
      priority: n.type === "ride_request" ? "high" : "default", channelId: n.type === "ride_request" ? "ride-requests" : "default" }),
  });
  await admin.from("notifications").update({ pushed_at: new Date().toISOString() }).eq("id", n.id);
  return json({ sent: res.ok });
});
