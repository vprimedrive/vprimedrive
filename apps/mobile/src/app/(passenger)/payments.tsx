import { Ionicons } from "@expo/vector-icons";
import { colors, formatNaira } from "@vprime/core";
import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { View } from "react-native";
import { Button, Card, EmptyState, ListItem, Row, Screen, SectionTitle, StatusChip, Text } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";

export default function Payments() {
  const { data: ctx } = useAppContext();
  const methods = useQuery({ queryKey: ["payment_methods"], queryFn: async () => (await supabase.from("payment_methods").select("*").order("is_default", { ascending: false })).data ?? [] });
  const history = useQuery({ queryKey: ["payments"], queryFn: async () => (await supabase.from("payments").select("id,trip_id,amount_kobo,status,reference,purpose,provider,created_at,paid_at,failure_reason").order("created_at", { ascending: false }).limit(50)).data ?? [] });
  useFocusEffect(useCallback(() => { history.refetch(); methods.refetch(); }, [history.refetch, methods.refetch]));
  const due = (history.data ?? []).filter((p: any) => p.status === "pending");
  const spent = (history.data ?? []).filter((p: any) => p.status === "success").reduce((a: number, p: any) => a + Number(p.amount_kobo), 0);

  return (
    <Screen>
      <Text variant="title">Payments</Text>
      <Card tone="dark">
        <Text variant="caption" style={{ color: "rgba(255,255,255,0.55)", fontWeight: "700" }}>SPENT WITH VPRIME</Text>
        <Text style={{ color: colors.primary, fontSize: 34, fontWeight: "800" }}>{formatNaira(spent)}</Text>
        <Text style={{ color: "rgba(255,255,255,0.7)" }}>{ctx?.payments_mode === "paystack" ? "Payments processed securely by Paystack" : "Demo mode · simulated payments"}</Text>
      </Card>
      {due.map((p: any) => (
        <Card key={p.id} tone="mint">
          <Row><Ionicons name="alert-circle" size={22} color={colors.primaryDeep} /><View style={{ flex: 1 }}><Text variant="label">Payment due {formatNaira(p.amount_kobo)}</Text><Text variant="caption">{p.purpose === "cancellation_fee" ? "Cancellation fee" : "Completed trip"}</Text></View>
            <Button title="Pay" size="sm" onPress={() => router.push(`/pay/${p.trip_id}`)} /></Row>
        </Card>
      ))}
      <SectionTitle action={<Text variant="caption" style={{ color: colors.primaryDeep, fontWeight: "700" }} onPress={() => router.push("/payment-methods")}>Manage</Text>}>Payment methods</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {(methods.data ?? []).map((m: any) => <ListItem key={m.id} icon="card-outline" title={`${m.brand?.toUpperCase()} •••• ${m.last4}`} subtitle={`Expires ${m.exp_month}/${m.exp_year}${m.is_default ? " · Default" : ""}`} />)}
        <ListItem icon="add-circle-outline" title="Add payment method" onPress={() => router.push("/payment-methods")} />
      </Card>
      <SectionTitle>Transaction history</SectionTitle>
      {!history.data?.length ? <EmptyState icon="receipt-outline" title="No payments yet" /> : (
        <Card style={{ paddingVertical: 4 }}>
          {history.data.map((p: any) => (
            <ListItem key={p.id} icon={p.status === "success" ? "checkmark-circle-outline" : p.status === "failed" ? "close-circle-outline" : "time-outline"}
              title={`${formatNaira(p.amount_kobo)} · ${p.purpose === "cancellation_fee" ? "Cancellation fee" : "Trip"}`}
              subtitle={`${new Date(p.paid_at ?? p.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })} · ${p.reference}${p.failure_reason ? ` · ${p.failure_reason}` : ""}`}
              right={<StatusChip status={p.status} />} onPress={() => router.push(`/trip-details/${p.trip_id}`)} />
          ))}
        </Card>
      )}
    </Screen>
  );
}
