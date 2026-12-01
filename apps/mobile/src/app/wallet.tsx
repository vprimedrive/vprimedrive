import { colors, formatNaira } from "@waka/core";
import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Card, Chip, EmptyState, KeyValue, ListItem, Row, Screen, SectionTitle, Text, type IconName } from "@/components/ui";
import { WalletCard } from "@/components/wallet-card";
import { useWallet } from "@/hooks/use-wallet";
import { supabase } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";

const ICON: Record<string, IconName> = {
  topup: "add-circle-outline", ride_payment: "car-outline", ride_earning: "cash-outline", withdrawal: "arrow-up-circle-outline",
  withdrawal_reversal: "return-down-back-outline", refund: "refresh-circle-outline", adjustment: "construct-outline",
  cancellation_fee_payment: "close-circle-outline", cancellation_fee_earning: "cash-outline",
};
const LABEL: Record<string, string> = {
  topup: "Wallet funded", ride_payment: "Ride payment", ride_earning: "Ride earnings", withdrawal: "Withdrawal", withdrawal_reversal: "Withdrawal returned",
  refund: "Refund", adjustment: "Adjustment", cancellation_fee_payment: "Cancellation fee", cancellation_fee_earning: "Cancellation fee earnings",
};

export default function WalletScreen() {
  const { data: ctx } = useAppContext();
  const w = useWallet();
  const [filter, setFilter] = useState<"all" | "in" | "out">("all");
  const entries = useQuery({ queryKey: ["wallet-entries", filter], queryFn: async () => {
    let q = supabase.from("wallet_entries").select("*").order("created_at", { ascending: false }).limit(100);
    if (filter === "in") q = q.gt("amount_kobo", 0);
    if (filter === "out") q = q.lt("amount_kobo", 0);
    return (await q).data ?? [];
  } });
  useFocusEffect(useCallback(() => { w.refetch(); entries.refetch(); }, [w.refetch, entries.refetch]));
  const isDriver = ctx?.driver?.status === "approved" || ctx?.driver?.status === "suspended";

  return (
    <Screen>
      <WalletCard driver={isDriver} />
      {w.data && <Card>
        <KeyValue k="Total funded" v={formatNaira(w.data.total_funded_kobo)} />
        <KeyValue k="Spent on rides" v={formatNaira(w.data.total_spent_kobo)} />
        {isDriver && <KeyValue k="Earned from rides" v={formatNaira(w.data.total_earned_kobo)} />}
        {isDriver && <KeyValue k="Withdrawn" v={formatNaira(w.data.total_withdrawn_kobo)} />}
      </Card>}
      {isDriver && <ListItem icon="business-outline" title="Payout bank account" subtitle={w.data?.payout_account ? `${w.data.payout_account.bank_name} ••${w.data.payout_account.account_number.slice(-4)} · ${w.data.payout_account.account_name}` : "Add where your withdrawals are paid"} onPress={() => router.push("/withdraw")} />}
      <SectionTitle>Wallet history</SectionTitle>
      <Row gap={8}>{(["all", "in", "out"] as const).map((f) => <Chip key={f} label={f === "all" ? "All" : f === "in" ? "Money in" : "Money out"} selected={filter === f} onPress={() => setFilter(f)} />)}</Row>
      {!entries.data?.length ? <EmptyState icon="wallet-outline" title="No wallet activity yet" body="Fund your wallet to pay for rides instantly." /> : (
        <Card style={{ paddingVertical: 4 }}>
          {entries.data.map((e: any) => (
            <ListItem key={e.id} icon={ICON[e.entry_type] ?? "swap-horizontal"} title={LABEL[e.entry_type] ?? e.entry_type}
              subtitle={`${e.description} · ${new Date(e.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}`}
              right={<Text style={{ fontWeight: "800", color: e.amount_kobo > 0 ? colors.primaryDeep : colors.dark }}>{e.amount_kobo > 0 ? "+" : "−"}{formatNaira(Math.abs(e.amount_kobo))}</Text>}
              onPress={e.trip_id ? () => router.push(`/trip-details/${e.trip_id}`) : undefined} />
          ))}
        </Card>
      )}
    </Screen>
  );
}
