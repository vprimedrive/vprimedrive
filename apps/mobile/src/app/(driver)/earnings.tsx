import { colors, formatNaira } from "@vprime/core";
import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { Button, Card, Chip, KeyValue, ListItem, Row, Screen, SectionTitle, Text } from "@/components/ui";
import { rpc, supabase } from "@/lib/supabase";

export default function Earnings() {
  const [period, setPeriod] = useState<"today" | "week" | "month" | "all_time">("week");
  const w = useQuery({ queryKey: ["wallet"], queryFn: () => rpc("driver_wallet") });
  const recent = useQuery({ queryKey: ["earnings-list"], queryFn: async () => (await supabase.from("driver_earnings").select("id,trip_id,gross_kobo,commission_kobo,net_kobo,created_at").order("created_at", { ascending: false }).limit(20)).data ?? [] });
  useFocusEffect(useCallback(() => { w.refetch(); recent.refetch(); }, [w.refetch, recent.refetch]));
  const p = w.data?.[period] ?? { gross: 0, net: 0, commission: 0, trips: 0 };
  const daily: Array<{ day: string; net: number }> = w.data?.daily ?? [];
  const max = Math.max(1, ...daily.map((d) => Number(d.net)));

  return (
    <Screen>
      <Text variant="title">Earnings</Text>
      <Row gap={8}>{([["today", "Today"], ["week", "Week"], ["month", "Month"], ["all_time", "All time"]] as const).map(([k, l]) => <Chip key={k} label={l} selected={period === k} onPress={() => setPeriod(k)} />)}</Row>
      <Card tone="dark">
        <Text variant="caption" style={{ color: "rgba(255,255,255,0.55)", fontWeight: "700" }}>NET EARNINGS</Text>
        <Text style={{ color: colors.primary, fontSize: 38, fontWeight: "800" }}>{formatNaira(Number(p.net))}</Text>
        <Text style={{ color: "rgba(255,255,255,0.7)" }}>{p.trips} completed trip{Number(p.trips) === 1 ? "" : "s"}</Text>
      </Card>
      <Card>
        <KeyValue k="Gross fares" v={formatNaira(Number(p.gross))} />
        <KeyValue k="Platform commission" v={`−${formatNaira(Number(p.commission))}`} />
        <KeyValue k="Net to you" v={formatNaira(Number(p.net))} strong />
      </Card>
      {daily.length > 0 && <Card>
        <Text variant="label">Last 7 days</Text>
        <Row style={{ alignItems: "flex-end", height: 110, gap: 8 }}>
          {daily.map((d) => (
            <View key={d.day} style={{ flex: 1, alignItems: "center", gap: 4 }}>
              <View style={{ width: "100%", height: Math.max(4, (Number(d.net) / max) * 80), backgroundColor: colors.primary, borderRadius: 6 }} />
              <Text variant="caption" style={{ fontSize: 10 }}>{new Date(d.day).toLocaleDateString("en-NG", { weekday: "short" })}</Text>
            </View>
          ))}
        </Row>
      </Card>}
      <Card>
        <KeyValue k="Available to withdraw" v={formatNaira(Number(w.data?.available_kobo ?? 0))} strong />
        <KeyValue k="Pending payouts" v={formatNaira(Number(w.data?.pending_payout_kobo ?? 0))} />
        <KeyValue k="Paid out" v={formatNaira(Number(w.data?.paid_out_kobo ?? 0))} />
        <Button title="Request withdrawal" size="md" onPress={() => router.push("/withdraw")} />
      </Card>
      <SectionTitle>Recent earnings</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {(recent.data ?? []).map((e: any) => (
          <ListItem key={e.id} icon="cash-outline" title={`+${formatNaira(Number(e.net_kobo))}`} subtitle={`Fare ${formatNaira(Number(e.gross_kobo))} · commission ${formatNaira(Number(e.commission_kobo))} · ${new Date(e.created_at).toLocaleDateString("en-NG")}`} onPress={() => router.push(`/trip-details/${e.trip_id}`)} />
        ))}
        {!recent.data?.length && <Text variant="caption" style={{ padding: 12 }}>No earnings yet.</Text>}
      </Card>
    </Screen>
  );
}
