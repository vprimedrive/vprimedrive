import { Ionicons } from "@expo/vector-icons";
import { colors, formatNaira } from "@waka/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Banner, Button, Card, Chip, Field, Row, Screen, Text } from "@/components/ui";
import { invalidateMoney, useWallet } from "@/hooks/use-wallet";
import { invoke, rpc, supabase } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";

const PRESETS = [100000, 200000, 500000, 1000000, 2000000];

export default function FundWallet() {
  const { data: ctx } = useAppContext();
  const qc = useQueryClient();
  const w = useWallet();
  const methods = useQuery({ queryKey: ["payment_methods"], queryFn: async () => (await supabase.from("payment_methods").select("*").order("is_default", { ascending: false })).data ?? [] });
  const [naira, setNaira] = useState("5000");
  const [methodId, setMethodId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const simulated = ctx?.payments_mode !== "paystack";
  const kobo = Math.round(Number(naira || 0) * 100);
  const min = w.data?.settings.min_topup_kobo ?? 10000, max = w.data?.settings.max_topup_kobo ?? 50000000;
  const valid = kobo >= min && kobo <= max;

  async function fund(succeed = true) {
    setBusy(true); setResult(null);
    try {
      if (simulated) {
        // Demo checkout: no edge function needed; the server refuses this in Paystack mode.
        const t = await rpc("create_wallet_topup", { p_amount_kobo: kobo, p_payment_method_id: methodId });
        const r = await rpc("simulate_wallet_topup", { p_topup_id: t.id, p_succeed: succeed });
        setResult(r.status === "success" ? { ok: true, text: `${formatNaira(kobo)} added to your wallet.` } : { ok: false, text: "The demo payment was declined." });
      } else {
        const r = await invoke("wallet-topup", { amount_kobo: kobo, payment_method_id: methodId });
        if (r.charged) {
          setResult(r.result?.status === "success" ? { ok: true, text: `${formatNaira(kobo)} added with your saved card.` } : { ok: false, text: "Your card was declined." });
        } else {
          await WebBrowser.openAuthSessionAsync(r.authorization_url, Linking.createURL("payment-complete"));
          const v = await invoke("wallet-topup", { action: "verify", reference: r.reference });
          setResult(v.status === "success" ? { ok: true, text: `${formatNaira(kobo)} added to your wallet.` }
            : v.status === "pending" ? { ok: false, text: "Payment not completed yet. If you were debited, your wallet updates automatically within minutes." } : { ok: false, text: "Payment failed." });
        }
      }
    } catch (e) { setResult({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); invalidateMoney(qc); }
  }

  if (result?.ok) {
    return (
      <Screen>
        <View style={{ alignItems: "center", gap: 10, marginTop: 30 }}>
          <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: colors.mint, alignItems: "center", justifyContent: "center" }}><Ionicons name="checkmark" size={48} color={colors.primaryDeep} /></View>
          <Text variant="title">Wallet funded</Text>
          <Text>{result.text}</Text>
          <Text style={{ fontSize: 30, fontWeight: "800", color: colors.dark }}>{w.data ? formatNaira(w.data.balance_kobo, { alwaysDecimals: true }) : "…"}</Text>
          <Text variant="caption">New balance</Text>
        </View>
        <Button title="Done" onPress={() => router.back()} />
        <Button title="Fund again" variant="ghost" onPress={() => setResult(null)} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Text variant="title">Fund your wallet</Text>
      <Text>Current balance <Text style={{ fontWeight: "800", color: colors.dark }}>{w.data ? formatNaira(w.data.balance_kobo) : "…"}</Text></Text>
      {simulated && <Banner tone="warning" icon="flask-outline" title="Demo mode">Funding uses a simulated checkout — no real money. Switch payments mode to Paystack in the admin dashboard for real funding.</Banner>}
      <Field label="Amount (₦)" value={naira} onChangeText={(v) => setNaira(v.replace(/[^0-9]/g, ""))} keyboardType="number-pad"
        error={naira && !valid ? `Enter between ${formatNaira(min)} and ${formatNaira(max)}` : null} />
      <Row gap={8} style={{ flexWrap: "wrap" }}>{PRESETS.map((p) => <Chip key={p} label={formatNaira(p)} selected={kobo === p} onPress={() => setNaira(String(p / 100))} />)}</Row>
      <Text variant="heading">Pay with</Text>
      <Pressable onPress={() => setMethodId(null)}>
        <Card style={{ borderWidth: methodId === null ? 2 : 1, borderColor: methodId === null ? colors.primary : colors.line }}>
          <Row><Ionicons name="lock-closed" size={20} color={colors.dark} /><View style={{ flex: 1 }}><Text variant="label">{simulated ? "Demo checkout" : "Card, bank transfer or USSD"}</Text><Text variant="caption">Secure Paystack checkout — WAKA never sees your card details</Text></View>
            {methodId === null && <Ionicons name="checkmark-circle" size={22} color={colors.primaryDeep} />}</Row>
        </Card>
      </Pressable>
      {(methods.data ?? []).map((m: any) => (
        <Pressable key={m.id} onPress={() => setMethodId(m.id)}>
          <Card style={{ borderWidth: methodId === m.id ? 2 : 1, borderColor: methodId === m.id ? colors.primary : colors.line }}>
            <Row><Ionicons name="card" size={20} color={colors.dark} /><View style={{ flex: 1 }}><Text variant="label">{m.brand?.toUpperCase()} •••• {m.last4}</Text><Text variant="caption">Saved card · one tap</Text></View>
              {methodId === m.id && <Ionicons name="checkmark-circle" size={22} color={colors.primaryDeep} />}</Row>
          </Card>
        </Pressable>
      ))}
      {result && !result.ok && <Banner tone="danger" title="Funding unsuccessful">{result.text}</Banner>}
      <Button title={`Add ${valid ? formatNaira(kobo) : ""} to wallet`} icon="wallet" onPress={() => fund(true)} loading={busy} disabled={!valid} />
      {simulated && <Button title="Simulate a declined payment" variant="ghost" onPress={() => fund(false)} disabled={busy || !valid} />}
    </Screen>
  );
}
