import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Alert } from "react-native";
import { Banner, Button, Card, EmptyState, ListItem, Screen, Text } from "@/components/ui";
import { invoke, rpc, supabase } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";

export default function PaymentMethods() {
  const { data: ctx } = useAppContext();
  const list = useQuery({ queryKey: ["payment_methods"], queryFn: async () => (await supabase.from("payment_methods").select("*").order("created_at")).data ?? [] });
  const [busy, setBusy] = useState(false);

  async function addCard() {
    setBusy(true);
    try {
      if (ctx?.payments_mode !== "paystack") {
        await rpc("dev_add_demo_card");
      } else {
        const r = await invoke("payments-add-card", {});
        await WebBrowser.openAuthSessionAsync(r.authorization_url, Linking.createURL("payment-complete"));
        Alert.alert("Card verification", "If the ₦50 verification charge succeeded, your card will appear here in a moment.");
      }
      setTimeout(() => list.refetch(), 1500);
      list.refetch();
    } catch (e) { Alert.alert("Couldn't add card", (e as Error).message); } finally { setBusy(false); }
  }
  async function remove(id: string) {
    Alert.alert("Remove card?", "", [{ text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: async () => { await supabase.from("payment_methods").delete().eq("id", id); list.refetch(); } }]);
  }
  return (
    <Screen>
      <Text variant="title">Payment methods</Text>
      <Banner tone="info" icon="lock-closed">VPrime never stores your card number or CVV. Cards are tokenised by Paystack; we keep only the brand, last 4 digits and expiry.</Banner>
      {!list.data?.length ? <EmptyState icon="card-outline" title="No saved cards" body="Add a card for one-tap payment after each trip." /> : (
        <Card style={{ paddingVertical: 4 }}>
          {list.data.map((m: any) => (
            <ListItem key={m.id} icon="card" title={`${m.brand?.toUpperCase()} •••• ${m.last4}`} subtitle={`Expires ${m.exp_month}/${m.exp_year}${m.bank ? ` · ${m.bank}` : ""}${m.is_default ? " · Default" : ""}`}
              onPress={() => Alert.alert(`${m.brand?.toUpperCase()} •••• ${m.last4}`, "", [
                { text: "Make default", onPress: () => rpc("set_default_payment_method", { p_id: m.id }).then(() => list.refetch()) },
                { text: "Remove", style: "destructive", onPress: () => remove(m.id) }, { text: "Close", style: "cancel" }])} />
          ))}
        </Card>
      )}
      <Button title={ctx?.payments_mode === "paystack" ? "Add card with Paystack" : "Add demo card (simulated)"} icon="add" onPress={addCard} loading={busy} />
      {ctx?.payments_mode === "paystack" && <Text variant="caption">A ₦50 verification charge is used to securely save your card.</Text>}
    </Screen>
  );
}
