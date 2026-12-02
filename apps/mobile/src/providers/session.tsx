import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { Platform } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { registerForPush, showOnce } from "@/lib/notifications";
import { channelName } from "@/lib/channel-name";
import { rpc, supabase } from "@/lib/supabase";

export interface AppContext {
  profile: { id: string; full_name: string; email: string; phone: string | null; phone_verified: boolean; avatar_url: string | null;
    account_status: "active" | "suspended"; active_mode: "passenger" | "driver"; onboarding_completed: boolean; intended_mode: string | null; is_demo: boolean };
  roles: string[];
  is_admin: boolean;
  driver: Record<string, any> | null;
  vehicle: Record<string, any> | null;
  active_trip_id: string | null;
  active_request_id: string | null;
  simulation_enabled: boolean;
  payments_mode: "simulated" | "paystack";
  unread_notifications: number;
  family_contacts?: number;
}

const SessionCtx = createContext<{ session: Session | null; ready: boolean }>({ session: null, ready: false });

export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5_000 } } });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      queryClient.invalidateQueries();
    });
    return () => sub.subscription.unsubscribe();
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      <SessionCtx.Provider value={{ session, ready }}>
        {session && <RealtimeNotifications userId={session.user.id} />}
        {children}
      </SessionCtx.Provider>
    </QueryClientProvider>
  );
}

export const useSession = () => useContext(SessionCtx);

/** Server-computed context: profile, roles, driver status, active trip, flags. */
export function useAppContext() {
  const { session } = useSession();
  return useQuery({
    queryKey: ["context", session?.user.id],
    enabled: Boolean(session),
    queryFn: () => rpc<AppContext>("get_my_context"),
    refetchInterval: 20_000,
  });
}

/** In-app notifications via realtime, plus push registration once signed in. */
function RealtimeNotifications({ userId }: { userId: string }) {
  const qc = useQueryClient();
  useEffect(() => {
    const open = (d: Record<string, any>) => {
      if (d?.conversation_id) router.push(`/chat/${d.conversation_id}`);
      else if (d?.trip_id) router.push(`/trip/${d.trip_id}`);
      else if (d?.direct || (d?.ride_request_id && !d?.driver_id)) router.push("/(driver)");
      else if (d?.driver_id) router.push("/my-drivers");
    };
    if (Platform.OS === "web") return;
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification.request.content.data as Record<string, any>));
    Notifications.getLastNotificationResponseAsync().then((r) => r && open(r.notification.request.content.data as Record<string, any>)).catch(() => {});
    return () => sub.remove();
  }, []);
  useEffect(() => {
    registerForPush();
    const ch = supabase.channel(channelName(`notifications:${userId}`))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, (payload) => {
        const n = payload.new as { id: string; type: string; title: string; body: string; data: Record<string, unknown> };
        showOnce(n);
        qc.invalidateQueries({ queryKey: ["context"] });
        qc.invalidateQueries({ queryKey: ["notifications"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [userId, qc]);
  return null;
}
