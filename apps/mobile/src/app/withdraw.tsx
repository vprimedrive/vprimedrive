import { Ionicons } from "@expo/vector-icons";
import { colors, formatNaira, NIGERIAN_BANKS } from "@waka/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Alert, FlatList, Modal, Pressable, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Banner, Button, Card, Field, KeyValue, ListItem, Row, Screen, SectionTitle, StatusChip, Text } from "@/components/ui";
import { invalidateMoney, useWallet } from "@/hooks/use-wallet";
import { invoke, rpc, supabase } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";

type Bank = { name: string; code: string };

export default function Withdraw() {
  const { data: ctx } = useAppContext();
  const qc = useQueryClient();
  const wallet = useWallet();
  const list = useQuery({ queryKey: ["withdrawals"], queryFn: async () => (await supabase.from("withdrawal_requests").select("*").order("created_at", { ascending: false })).data ?? [] });
  const live = ctx?.payments_mode === "paystack";
  const banks = useQuery({ queryKey: ["banks", live], queryFn: async () => {
    if (!live) return NIGERIAN_BANKS;
    try { return (await invoke<{ banks: Bank[] }>("payout-account", { action: "banks" })).banks; } catch { return NIGERIAN_BANKS; }
  } });
  const acct = wallet.data?.payout_account;
  const [editing, setEditing] = useState(false);
  const [bank, setBank] = useState<Bank | null>(null);
  const [number, setNumber] = useState("");
  const [name, setName] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [search, setSearch] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const available = Number(wallet.data?.balance_kobo ?? 0);
  const kobo = Math.round(Number(amount || 0) * 100);
  const min = wallet.data?.settings.min_withdrawal_kobo ?? 100000;
  const autoLimit = wallet.data?.settings.auto_payouts ? wallet.data.settings.auto_payout_limit_kobo : 0;

  // Resolve the account holder's name as soon as 10 digits + bank are entered.
  useEffect(() => {
    setName(null);
    if (!bank || number.length !== 10) return;
    let cancelled = false;
    (async () => {
      try {
        if (!live) { if (!cancelled) setName(ctx?.profile.full_name?.toUpperCase() ?? "DEMO ACCOUNT"); return; }
        const r = await invoke<{ account_name: string }>("payout-account", { action: "resolve", bank_code: bank.code, account_number: number });
        if (!cancelled) setName(r.account_name);
      } catch (e) { if (!cancelled) setName(""); Alert.alert("Couldn't verify account", (e as Error).message); }
    })();
    return () => { cancelled = true; };
  }, [bank?.code, number, live]);

  async function saveAccount() {
    if (!bank || !name) return;
    setBusy("save");
    try {
      if (live) await invoke("payout-account", { action: "save", bank_code: bank.code, bank_name: bank.name, account_number: number });
      else await rpc("save_payout_account", { p_bank_code: bank.code, p_bank_name: bank.name, p_account_number: number, p_account_name: name });
      setEditing(false);
      invalidateMoney(qc);
    } catch (e) { Alert.alert("Couldn't save account", (e as Error).message); } finally { setBusy(null); }
  }

  async function withdraw() {
    setBusy("withdraw");
    try {
      const r = await rpc("request_withdrawal", { p_amount_kobo: kobo });
      let msg = r.status === "paid" ? `${formatNaira(kobo)} has been paid to your bank (demo payout).`
        : "Your request was sent to WAKA finance for approval. The money is held from your wallet until it's paid.";
      if (r.auto_payout) {
        try {
          const p = await invoke("payouts-process", { withdrawal_id: r.id });
          msg = p.status === "paid" ? `${formatNaira(kobo)} sent to your bank.` : "Transfer started — it usually arrives within minutes.";
        } catch (e) { msg = `Your withdrawal is queued for manual processing (${(e as Error).message}).`; }
      }
      Alert.alert("Withdrawal", msg);
      setAmount("");
    } catch (e) { Alert.alert("Couldn't withdraw", (e as Error).message); }
    finally { setBusy(null); invalidateMoney(qc); list.refetch(); }
  }

  const showForm = editing || !acct;
  const filtered = (banks.data ?? []).filter((b) => b.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <Screen>
      <Card tone="dark">
        <Text variant="caption" style={{ color: "rgba(255,255,255,0.55)", fontWeight: "700" }}>AVAILABLE IN WALLET</Text>
        <Text style={{ color: colors.primary, fontSize: 36, fontWeight: "800" }}>{formatNaira(available, { alwaysDecimals: true })}</Text>
        <Text style={{ color: "rgba(255,255,255,0.7)" }}>Your share of every ride (after WAKA's commission) is credited here automatically.</Text>
      </Card>

      <SectionTitle>Payout account</SectionTitle>
      {showForm ? (
        <Card>
          <Pressable onPress={() => setPicker(true)}>
            <View style={{ gap: 6 }}>
              <Text variant="label">Bank</Text>
              <Row style={{ height: 52, borderRadius: 14, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, justifyContent: "space-between" }}>
                <Text style={{ color: bank ? colors.dark : colors.muted }}>{bank?.name ?? "Select your bank"}</Text>
                <Ionicons name="chevron-down" size={18} color={colors.muted} />
              </Row>
            </View>
          </Pressable>
          <Field label="Account number" value={number} onChangeText={(v) => setNumber(v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={10} />
          {number.length === 10 && bank && (name === null ? <Text variant="caption">Verifying account…</Text>
            : name ? <Banner tone="success" icon="person-circle">{name}</Banner> : <Banner tone="danger">Account could not be verified</Banner>)}
          {!live && <Text variant="caption">Demo mode: account names aren't checked with the bank.</Text>}
          <Button title="Save payout account" size="md" onPress={saveAccount} loading={busy === "save"} disabled={!bank || number.length !== 10 || !name} />
          {acct && <Button title="Cancel" variant="ghost" size="sm" onPress={() => setEditing(false)} />}
        </Card>
      ) : (
        <Card>
          <Row><Ionicons name="business" size={22} color={colors.dark} /><View style={{ flex: 1 }}><Text variant="label">{acct!.account_name}</Text><Text variant="caption">{acct!.bank_name} · {acct!.account_number}{acct!.verified ? " · verified" : ""}</Text></View>
            <Text variant="caption" style={{ color: colors.primaryDeep, fontWeight: "700" }} onPress={() => setEditing(true)}>Change</Text></Row>
        </Card>
      )}

      {acct && !editing && <>
        <SectionTitle>Withdraw</SectionTitle>
        <Field label="Amount (₦)" value={amount} onChangeText={(v) => setAmount(v.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" placeholder={`Minimum ${formatNaira(min)}`}
          error={kobo > available ? "More than your wallet balance" : null} />
        <Row gap={8}>
          <Button size="sm" variant="outline" title="All" onPress={() => setAmount(String(Math.floor(available / 100)))} />
          <Text variant="caption" style={{ flex: 1 }}>{autoLimit ? `Withdrawals up to ${formatNaira(autoLimit)} are paid automatically${live ? " via Paystack" : " (demo)"}. Larger amounts are approved by WAKA finance.` : "Withdrawals are reviewed by WAKA finance before payout."}</Text>
        </Row>
        <Button title={`Withdraw ${kobo ? formatNaira(kobo) : ""}`} icon="arrow-up" onPress={withdraw} loading={busy === "withdraw"} disabled={kobo < min || kobo > available} />
      </>}

      <SectionTitle>Withdrawal history</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {(list.data ?? []).map((r: any) => <ListItem key={r.id} icon="arrow-up-circle-outline" title={formatNaira(Number(r.amount_kobo))}
          subtitle={`${r.bank_name} ••${r.account_number.slice(-4)} · ${new Date(r.created_at).toLocaleDateString("en-NG")}${r.failure_reason ? ` · ${r.failure_reason}` : r.admin_note ? ` · ${r.admin_note}` : ""}`} right={<StatusChip status={r.status} />} />)}
        {!list.data?.length && <Text variant="caption" style={{ padding: 12 }}>No withdrawals yet.</Text>}
      </Card>
      <KeyValue k="Total paid out" v={formatNaira((list.data ?? []).filter((r: any) => r.status === "paid").reduce((a: number, r: any) => a + Number(r.amount_kobo), 0))} />

      <Modal visible={picker} animationType="slide" onRequestClose={() => setPicker(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.white }}>
          <Row style={{ padding: 16, gap: 10 }}>
            <TextInput autoFocus placeholder="Search banks" value={search} onChangeText={setSearch} style={{ flex: 1, height: 46, borderRadius: 12, backgroundColor: colors.background, paddingHorizontal: 14, fontSize: 16 }} />
            <Text variant="label" onPress={() => setPicker(false)}>Close</Text>
          </Row>
          <FlatList data={filtered} keyExtractor={(b) => b.code} contentContainerStyle={{ paddingHorizontal: 16 }}
            renderItem={({ item }) => <ListItem icon="business-outline" title={item.name} onPress={() => { setBank(item); setPicker(false); setSearch(""); }} />} />
        </SafeAreaView>
      </Modal>
    </Screen>
  );
}
