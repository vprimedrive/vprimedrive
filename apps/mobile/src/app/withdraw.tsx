import { colors, formatNaira } from "@vprime/core";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "react-native";
import { Banner, Button, Card, Field, KeyValue, ListItem, Screen, SectionTitle, StatusChip, Text } from "@/components/ui";
import { rpc, supabase } from "@/lib/supabase";

export default function Withdraw() {
  const w = useQuery({ queryKey: ["wallet"], queryFn: () => rpc("driver_wallet") });
  const list = useQuery({ queryKey: ["withdrawals"], queryFn: async () => (await supabase.from("withdrawal_requests").select("*").order("created_at", { ascending: false })).data ?? [] });
  const [f, setF] = useState({ amount: "", bank: "", account: "", name: "" });
  const [busy, setBusy] = useState(false);
  const available = Number(w.data?.available_kobo ?? 0);
  const amountKobo = Math.round(Number(f.amount || 0) * 100);

  async function submit() {
    setBusy(true);
    try {
      await rpc("request_withdrawal", { p_amount_kobo: amountKobo, p_bank_name: f.bank, p_account_number: f.account, p_account_name: f.name });
      Alert.alert("Request submitted", "An administrator will review and process your payout.");
      setF({ ...f, amount: "" });
      w.refetch(); list.refetch();
    } catch (e) { Alert.alert("Couldn't submit", (e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Screen>
      <Card tone="dark">
        <Text variant="caption" style={{ color: "rgba(255,255,255,0.55)", fontWeight: "700" }}>AVAILABLE BALANCE</Text>
        <Text style={{ color: colors.primary, fontSize: 36, fontWeight: "800" }}>{formatNaira(available)}</Text>
        <Text style={{ color: "rgba(255,255,255,0.7)" }}>Pending payouts {formatNaira(Number(w.data?.pending_payout_kobo ?? 0))}</Text>
      </Card>
      <Field label="Amount (₦)" value={f.amount} onChangeText={(v) => setF({ ...f, amount: v.replace(/[^0-9.]/g, "") })} keyboardType="decimal-pad" placeholder="Minimum ₦1,000"
        error={amountKobo > available ? "More than your available balance" : null} />
      <Field label="Bank" value={f.bank} onChangeText={(v) => setF({ ...f, bank: v })} placeholder="e.g. GTBank" />
      <Field label="Account number" value={f.account} onChangeText={(v) => setF({ ...f, account: v.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={10} error={f.account && f.account.length !== 10 ? "NUBAN account numbers have 10 digits" : null} />
      <Field label="Account name" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} />
      <Banner tone="info">Payouts are reviewed by VPrime finance and sent to your bank account. Every payout is recorded in your transaction history.</Banner>
      <Button title={`Withdraw ${amountKobo ? formatNaira(amountKobo) : ""}`} onPress={submit} loading={busy} disabled={amountKobo < 100000 || amountKobo > available || f.account.length !== 10 || !f.bank || !f.name} />
      <SectionTitle>Withdrawal history</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {(list.data ?? []).map((r: any) => <ListItem key={r.id} icon="arrow-up-circle-outline" title={formatNaira(Number(r.amount_kobo))} subtitle={`${r.bank_name} ••${r.account_number.slice(-4)} · ${new Date(r.created_at).toLocaleDateString("en-NG")}${r.admin_note ? ` · ${r.admin_note}` : ""}`} right={<StatusChip status={r.status} />} />)}
        {!list.data?.length && <Text variant="caption" style={{ padding: 12 }}>No withdrawals yet.</Text>}
      </Card>
      <KeyValue k="Total paid out" v={formatNaira(Number(w.data?.paid_out_kobo ?? 0))} />
    </Screen>
  );
}
