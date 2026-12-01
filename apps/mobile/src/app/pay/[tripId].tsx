import { Ionicons } from "@expo/vector-icons";
import { colors, formatNaira } from "@vprime/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Banner, Button, Card, KeyValue, LoadingState, Row, Screen, Text } from "@/components/ui";
import { useTrip } from "@/hooks/use-trip";
import { invoke, rpc, supabase } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";

type Result = { ok: true; reference: string } | { ok: false; message: string } | null;

export default function Pay() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { data: ctx } = useAppContext();
  const trip = useTrip(tripId);
  const qc = useQueryClient();
  const methods = useQuery({ queryKey: ["payment_methods"], queryFn: async () => (await supabase.from("payment_methods").select("*").order("is_default", { ascending: false })).data ?? [] });
  const [methodId, setMethodId] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const simulated = ctx?.payments_mode !== "paystack";
  const selected = methodId === undefined ? methods.data?.find((m: any) => m.is_default)?.id ?? null : methodId;

  if (trip.isLoading) return <LoadingState />;
  const t = trip.data?.trip;
  if (!t) return <Screen><Banner tone="danger">Trip not found</Banner></Screen>;
  const amount = Number(trip.data?.payment?.amount_kobo ?? t.total_fare_kobo);
  const done = t.status === "completed" || trip.data?.payment?.status === "success";

  async function paySimulated(succeed: boolean) {
    setBusy(true); setResult(null);
    try {
      const payment = await rpc("prepare_trip_payment", { p_trip_id: tripId, p_payment_method_id: selected });
      const r = await rpc("simulate_payment", { p_payment_id: payment.id, p_succeed: succeed });
      setResult(r.status === "success" ? { ok: true, reference: payment.reference } : { ok: false, message: "The demo card was declined. Try again." });
    } catch (e) { setResult({ ok: false, message: (e as Error).message }); }
    finally { setBusy(false); qc.invalidateQueries({ queryKey: ["trip", tripId] }); qc.invalidateQueries({ queryKey: ["context"] }); }
  }

  async function payPaystack() {
    setBusy(true); setResult(null);
    try {
      const init = await invoke("payments-initialize", { trip_id: tripId, payment_method_id: selected });
      if (init.already_paid) return setResult({ ok: true, reference: init.payment.reference });
      if (init.charged) {
        setResult(init.result?.status === "success" ? { ok: true, reference: init.payment_id } : { ok: false, message: "Your saved card was declined. Try another card." });
      } else {
        await WebBrowser.openAuthSessionAsync(init.authorization_url, Linking.createURL("payment-complete"));
        // Whether redirected or closed, verify server-side (the webhook may already have settled it).
        const v = await invoke("payments-verify", { reference: init.reference });
        setResult(v.status === "success" ? { ok: true, reference: init.reference } : v.status === "pending"
          ? { ok: false, message: "Payment not completed yet. If you were charged, it will confirm shortly." } : { ok: false, message: "Payment failed. Please try again." });
      }
    } catch (e) { setResult({ ok: false, message: (e as Error).message }); }
    finally { setBusy(false); qc.invalidateQueries({ queryKey: ["trip", tripId] }); qc.invalidateQueries({ queryKey: ["context"] }); }
  }

  if (done || result?.ok) {
    return (
      <Screen>
        <View style={{ alignItems: "center", gap: 10, marginTop: 30 }}>
          <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: colors.mint, alignItems: "center", justifyContent: "center" }}><Ionicons name="checkmark" size={48} color={colors.primaryDeep} /></View>
          <Text variant="title">Payment confirmed</Text>
          <Text style={{ fontSize: 32, fontWeight: "800", color: colors.dark }}>{formatNaira(amount, { alwaysDecimals: true })}</Text>
          <Text variant="caption">Verified by the server · {result?.ok ? `Ref ${result.reference}` : trip.data?.payment?.reference}</Text>
        </View>
        <Button title="Rate your trip" onPress={() => router.replace(`/trip/${tripId}`)} />
        <Button title="View receipt" variant="outline" onPress={() => router.replace(`/trip-details/${tripId}`)} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Card tone="dark">
        <Text variant="caption" style={{ color: "rgba(255,255,255,0.55)", fontWeight: "700" }}>AMOUNT DUE</Text>
        <Text style={{ color: colors.primary, fontSize: 40, fontWeight: "800" }}>{formatNaira(amount, { alwaysDecimals: true })}</Text>
        <Text style={{ color: "rgba(255,255,255,0.7)" }}>Trip to {t.dropoff_address.split(",")[0]}</Text>
      </Card>
      {trip.data?.breakdown && <Card>
        <KeyValue k="Metered driving" v={formatNaira(trip.data.breakdown.metered_fare_kobo)} />
        {trip.data.breakdown.waiting_fee_kobo > 0 && <KeyValue k="Waiting time" v={formatNaira(trip.data.breakdown.waiting_fee_kobo)} />}
        {trip.data.breakdown.base_fare_kobo > 0 && <KeyValue k="Base fare" v={formatNaira(trip.data.breakdown.base_fare_kobo)} />}
        {trip.data.breakdown.booking_fee_kobo > 0 && <KeyValue k="Booking fee" v={formatNaira(trip.data.breakdown.booking_fee_kobo)} />}
        <KeyValue k="Total" v={formatNaira(amount, { alwaysDecimals: true })} strong />
      </Card>}
      {simulated && <Banner tone="warning" icon="flask-outline" title="Simulated payments (demo)">No real money moves. Switch payments mode to Paystack in the admin dashboard to use Paystack checkout.</Banner>}
      <Text variant="heading">Pay with</Text>
      {(methods.data ?? []).map((m: any) => (
        <Pressable key={m.id} onPress={() => setMethodId(m.id)}>
          <Card style={{ borderWidth: selected === m.id ? 2 : 1, borderColor: selected === m.id ? colors.primary : colors.line }}>
            <Row><Ionicons name="card" size={22} color={colors.dark} /><View style={{ flex: 1 }}><Text variant="label">{m.brand?.toUpperCase()} •••• {m.last4}</Text><Text variant="caption">Expires {m.exp_month}/{m.exp_year}{m.is_default ? " · Default" : ""}</Text></View>
              {selected === m.id && <Ionicons name="checkmark-circle" size={22} color={colors.primaryDeep} />}</Row>
          </Card>
        </Pressable>
      ))}
      <Pressable onPress={() => setMethodId(null)}>
        <Card style={{ borderWidth: selected === null ? 2 : 1, borderColor: selected === null ? colors.primary : colors.line }}>
          <Row><Ionicons name="lock-closed" size={20} color={colors.dark} /><View style={{ flex: 1 }}><Text variant="label">{simulated ? "Demo checkout" : "New card, bank transfer or USSD"}</Text><Text variant="caption">{simulated ? "Simulated secure checkout" : "Secure Paystack checkout — VPrime never sees your card details"}</Text></View>
            {selected === null && <Ionicons name="checkmark-circle" size={22} color={colors.primaryDeep} />}</Row>
        </Card>
      </Pressable>
      {result && !result.ok && <Banner tone="danger" title="Payment unsuccessful">{result.message}</Banner>}
      {simulated ? <>
        <Button title={`Pay ${formatNaira(amount)}`} icon="lock-closed" onPress={() => paySimulated(true)} loading={busy} />
        <Button title="Simulate a declined card" variant="ghost" onPress={() => paySimulated(false)} disabled={busy} />
      </> : <Button title={`Pay ${formatNaira(amount)}`} icon="lock-closed" onPress={payPaystack} loading={busy} />}
    </Screen>
  );
}
