import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Switch } from "react-native";
import { Banner, Button, Card, KeyValue, Row, Screen, SectionTitle, Text } from "@/components/ui";
import { useSimulator } from "@/hooks/use-simulator";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, DEV_TOOLS, SUPABASE_URL } from "@/lib/config";
import { getCurrentLocation, setDemoLocation, usingDemoLocation } from "@/lib/location";
import { mapsMode } from "@/lib/maps";
import { simulator } from "@/lib/simulator";
import { rpc, supabase } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";

/** Developer simulation control panel. Not reachable in production builds (DEV_TOOLS=false) and every action is also refused server-side unless simulation is enabled. */
export default function DevPanel() {
  const { data: ctx, refetch } = useAppContext();
  const qc = useQueryClient();
  const sim = useSimulator();
  const [demoLoc, setDemoLoc] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { usingDemoLocation().then(setDemoLoc); }, []);
  if (!DEV_TOOLS) return <Screen><Text>Developer tools are disabled in this build.</Text></Screen>;

  async function run(label: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(label);
    try { await fn(); if (done) Alert.alert("Done", done); await qc.invalidateQueries(); } catch (e) { Alert.alert(label, (e as Error).message); } finally { setBusy(null); }
  }
  return (
    <Screen>
      <Banner tone="warning" title="Developer simulation">For testing only. The server refuses these actions when simulation is disabled in the admin dashboard.</Banner>
      <Card>
        <KeyValue k="Backend" v={SUPABASE_URL.replace(/^https?:\/\//, "")} />
        <KeyValue k="Server simulation" v={ctx?.simulation_enabled ? "Enabled" : "Disabled"} />
        <KeyValue k="Payments mode" v={ctx?.payments_mode ?? "—"} />
        <KeyValue k="Maps" v={{ google: "Google (live traffic)", geoapify: "Geoapify (free tier)", openstreetmap: "OpenStreetMap + OSRM (free)", demo: "Offline fallback" }[mapsMode()]} />
        <KeyValue k="Signed in as" v={ctx?.profile.email ?? "—"} />
        <KeyValue k="Mode / driver status" v={`${ctx?.profile.active_mode} / ${ctx?.driver?.status ?? "not a driver"}`} />
      </Card>
      <SectionTitle>Location</SectionTitle>
      <Card>
        <Row style={{ justifyContent: "space-between" }}><Text variant="label">Use demo location (Lagos)</Text><Switch value={demoLoc} onValueChange={async (v) => { setDemoLoc(v); await setDemoLocation(v); qc.invalidateQueries(); }} /></Row>
        <Text variant="caption">On: everything happens around Victoria Island, Lagos. Off: real device GPS.</Text>
        <Button title="Place demo drivers near me" size="md" loading={busy === "place"} onPress={() => run("place", async () => {
          const l = await getCurrentLocation();
          const n = await rpc("dev_place_demo_drivers", { p_lat: l.coords.lat, p_lng: l.coords.lng });
          Alert.alert("Demo drivers placed", `${n} approved demo drivers are now online 0.6–3 km from you.`);
        })} />
      </Card>
      <SectionTitle>GPS simulator</SectionTitle>
      <Card>
        {sim ? <>
          <KeyValue k="Trip" v={sim.tripId.slice(0, 8)} />
          <KeyValue k="State" v={sim.mode === "driving" ? `Driving at ${Math.round(sim.speed * 3.6)} km/h` : "Stopped"} />
          <KeyValue k="Fixes sent" v={String(sim.sent)} />
          {sim.error && <Banner tone="danger">{sim.error}</Banner>}
          <Row>
            <Button size="sm" title={sim.mode === "driving" ? "Stop movement" : "Resume movement"} style={{ flex: 1 }} onPress={() => simulator.setMode(sim.mode === "driving" ? "stopped" : "driving")} />
            <Button size="sm" variant="outline" title="End simulation" onPress={() => simulator.stop()} />
          </Row>
          <Button size="sm" variant="ghost" title="Open trip" onPress={() => router.push(`/trip/${sim.tripId}`)} />
        </> : <Text variant="caption">Start the simulator from an in-progress trip screen. It drives the route and sends fixes through the normal GPS validation.</Text>}
      </Card>
      <SectionTitle>Payments</SectionTitle>
      <Card><Button size="md" variant="outline" title="Add a demo saved card" loading={busy === "card"} onPress={() => run("card", () => rpc("dev_add_demo_card"), "Demo card added")} /></Card>
      <SectionTitle>Switch demo account</SectionTitle>
      <Card style={{ gap: 8 }}>
        {DEMO_ACCOUNTS.map((a) => (
          <Button key={a.email} size="sm" variant={ctx?.profile.email === a.email ? "dark" : "outline"} title={a.label} loading={busy === a.email}
            onPress={() => run(a.email, async () => { simulator.stop(); await supabase.auth.signOut(); const { error } = await supabase.auth.signInWithPassword({ email: a.email, password: DEMO_PASSWORD }); if (error) throw error; await refetch(); router.replace("/"); })} />
        ))}
        <Text variant="caption">Password for all demo accounts: {DEMO_PASSWORD}. Admin dashboard: admin@waka.test</Text>
      </Card>
    </Screen>
  );
}
