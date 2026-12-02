import { colors, formatNaira } from "@waka/core";
import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, Chip, EmptyState, ErrorState, Row, StatusChip, Text } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/providers/session";

export function TripList({ as }: { as: "passenger" | "driver" }) {
  const { session } = useSession();
  const [filter, setFilter] = useState<"all" | "completed" | "cancelled">("all");
  const q = useQuery({
    queryKey: ["trips", as, filter],
    queryFn: async () => {
      let query = supabase.from("trips").select("id,status,pickup_address,dropoff_address,total_fare_kobo,driver_earning_kobo,created_at,active_ms")
        .eq(as === "passenger" ? "passenger_id" : "driver_id", session!.user.id).order("created_at", { ascending: false }).limit(100);
      if (filter !== "all") query = query.eq("status", filter);
      const { data, error } = await query;
      if (error) throw error;
      return data;
    },
  });
  useFocusEffect(useCallback(() => { q.refetch(); }, [q.refetch]));
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ padding: 20, paddingBottom: 8, gap: 12 }}>
        <Row style={{ justifyContent: "space-between" }}>
          <Text variant="title">{as === "driver" ? "Trip history" : "Your trips"}</Text>
          <Chip label={as === "driver" ? "Messages" : "My drivers"} icon={as === "driver" ? "chatbubbles-outline" : "heart-outline"} onPress={() => router.push(as === "driver" ? "/messages" : "/my-drivers")} />
        </Row>
        <Row gap={8}>{(["all", "completed", "cancelled"] as const).map((f) => <Chip key={f} label={f[0].toUpperCase() + f.slice(1)} selected={filter === f} onPress={() => setFilter(f)} />)}</Row>
      </View>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <FlatList data={q.data ?? []} keyExtractor={(t) => t.id} contentContainerStyle={{ padding: 20, paddingTop: 8, gap: 10 }}
          refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={() => { q.refetch(); }} />}
          ListEmptyComponent={q.isLoading ? undefined : <EmptyState icon="car-outline" title="No trips yet" body={as === "driver" ? "Go online to start receiving ride requests." : "Your rides will appear here."} />}
          renderItem={({ item: t }) => (
            <Card onPress={() => router.push(["accepted", "arrived", "in_progress"].includes(t.status) ? `/trip/${t.id}` : `/trip-details/${t.id}`)}>
              <Row style={{ justifyContent: "space-between" }}>
                <Text variant="caption">{new Date(t.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</Text>
                <StatusChip status={t.status} />
              </Row>
              <Text variant="label" numberOfLines={1}>{t.dropoff_address}</Text>
              <Row style={{ justifyContent: "space-between" }}>
                <Text variant="caption" numberOfLines={1} style={{ flex: 1 }}>From {t.pickup_address}</Text>
                <Text variant="heading">{t.total_fare_kobo != null ? formatNaira(as === "driver" ? Number(t.driver_earning_kobo) : Number(t.total_fare_kobo)) : "—"}</Text>
              </Row>
            </Card>
          )} />
      )}
    </SafeAreaView>
  );
}

