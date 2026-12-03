import { Ionicons } from "@expo/vector-icons";
import { colors, decodePolyline, syntheticRoute } from "@waka/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { useSimulator } from "@/hooks/use-simulator";
import { DEV_TOOLS } from "@/lib/config";
import { simulator } from "@/lib/simulator";
import { approachSim } from "@/lib/approach-sim";
import { rpc } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";
import { Button, Chip, Row, Text } from "./ui";

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ borderWidth: 1.5, borderStyle: "dashed", borderColor: "#E8A317", backgroundColor: "#FFFBF0", borderRadius: 16, padding: 12, gap: 10 }}>
      <Row gap={6}><Ionicons name="construct" size={14} color="#8A5D00" /><Text variant="caption" style={{ color: "#8A5D00", fontWeight: "800" }}>DEVELOPER SIMULATION · {title}</Text></Row>
      {children}
    </View>
  );
}

/** While searching: let a solo tester accept as the demo driver who received the offer. */
export function DevDriverOffers({ requestId }: { requestId: string }) {
  const { data: ctx } = useAppContext();
  const qc = useQueryClient();
  const offers = useQuery({ queryKey: ["dev-offers", requestId], enabled: Boolean(ctx?.simulation_enabled), queryFn: () => rpc<any[]>("dev_pending_offers", { p_request_id: requestId }), refetchInterval: 2000 });
  if (!DEV_TOOLS || !ctx?.simulation_enabled) return null;
  const o = offers.data?.[0];
  return (
    <Shell title="DEMO DRIVER">
      {o ? <>
        <Text variant="caption">Offer sent to demo driver <Text variant="caption" style={{ fontWeight: "700", color: colors.dark }}>{o.driver_name}</Text>.</Text>
        <Row>
          <Button size="sm" title="Accept as driver" style={{ flex: 1 }} onPress={async () => {
            try { await rpc("dev_driver_act", { p_driver_id: o.driver_id, p_action: "accept", p_target: o.offer_id }); qc.invalidateQueries({ queryKey: ["request", requestId] }); }
            catch (e) { Alert.alert("Simulation", (e as Error).message); }
          }} />
          <Button size="sm" variant="outline" title="Decline" style={{ flex: 1 }} onPress={() => rpc("dev_driver_act", { p_driver_id: o.driver_id, p_action: "decline", p_target: o.offer_id }).catch((e) => Alert.alert("Simulation", e.message))} />
        </Row>
      </> : <Text variant="caption">Waiting for an offer to a demo driver… (a real driver on another phone can accept too)</Text>}
    </Shell>
  );
}

/** During a trip: GPS simulator + (for a solo passenger) the demo driver's trip controls. */
export function DevTripControls({ view }: { view: { trip: Record<string, any>; role: string; driver: any; driver_location?: { lat: number; lng: number } | null } }) {
  const { data: ctx } = useAppContext();
  const sim = useSimulator();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => approachSim.subscribe(() => tick((n) => n + 1)), []);
  if (!DEV_TOOLS || !ctx?.simulation_enabled) return null;
  const t = view.trip;
  const asPassenger = view.role === "passenger";
  const actAs = asPassenger ? t.driver_id : null;
  const running = sim?.tripId === t.id;
  const approaching = approachSim.isRunningFor(t.id);
  const path = t.route_polyline ? decodePolyline(t.route_polyline) : syntheticRoute({ lat: t.pickup_lat, lng: t.pickup_lng }, { lat: t.dropoff_lat, lng: t.dropoff_lng });

  async function act(action: "arrive" | "start" | "end") {
    setBusy(true);
    try {
      if (action === "end") simulator.stop();
      await rpc("dev_driver_act", { p_driver_id: t.driver_id, p_action: action, p_target: t.id });
      if (action === "start") simulator.start(t.id, path, { actAsDriverId: actAs });
      qc.invalidateQueries({ queryKey: ["trip", t.id] });
    } catch (e) { Alert.alert("Simulation", (e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Shell title={asPassenger ? "ACTING AS DEMO DRIVER" : "GPS SIMULATOR"}>
      {asPassenger && t.status === "accepted" && <>
        {approaching ? <>
          <Text variant="caption">Driver is driving to your pickup along the road… {approachSim.progress()}%</Text>
          <Button size="sm" variant="outline" title="Stop driving" onPress={() => approachSim.stop()} />
        </> : <Button size="sm" icon="car-sport" title="Driver drives to pickup (watch the map)" loading={busy} onPress={() => {
          const from = view.driver_location ?? { lat: t.pickup_lat + 0.006, lng: t.pickup_lng + 0.006 };
          approachSim.start(t.id, t.driver_id, from, { lat: t.pickup_lat, lng: t.pickup_lng }, () => act("arrive")).catch((e) => Alert.alert("Simulation", (e as Error).message));
        }} />}
        <Button size="sm" variant="outline" title="Skip: driver arrives now" onPress={() => { approachSim.stop(); act("arrive"); }} loading={busy} />
      </>}
      {asPassenger && t.status === "arrived" && <Button size="sm" title="Driver starts trip (+ simulate GPS)" onPress={() => act("start")} loading={busy} />}
      {t.status === "in_progress" && <>
        {!running ? (
          <Button size="sm" icon="play" title="Start GPS simulation" onPress={() => simulator.start(t.id, path, { actAsDriverId: actAs })} />
        ) : <>
          <Row>
            {sim?.mode === "driving"
              ? <Button size="sm" icon="pause" variant="dark" title="Stop moving" style={{ flex: 1 }} onPress={() => simulator.setMode("stopped")} />
              : <Button size="sm" icon="play" title="Resume moving" style={{ flex: 1 }} onPress={() => simulator.setMode("driving")} />}
            <Button size="sm" variant="outline" title="Stop sim" onPress={() => simulator.stop()} />
          </Row>
          <Row gap={6}>
            <Text variant="caption">Speed:</Text>
            {[6, 11, 17].map((v) => <Chip key={v} label={`${Math.round(v * 3.6)} km/h`} selected={sim?.speed === v} onPress={() => simulator.setSpeed(v)} />)}
          </Row>
          <Text variant="caption">{sim?.mode === "driving" ? "Moving: meter counts every second." : "Stationary: first grace period still counts, then the meter pauses."} {sim?.sent} fixes sent.{sim?.error ? ` Last error: ${sim.error}` : ""}</Text>
        </>}
        {asPassenger && <Button size="sm" variant="danger" title="Driver ends trip" onPress={() => act("end")} loading={busy} />}
      </>}
      {!["accepted", "arrived", "in_progress"].includes(t.status) && <Text variant="caption">Nothing to simulate at this stage.</Text>}
    </Shell>
  );
}
