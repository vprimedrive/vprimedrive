import { Ionicons } from "@expo/vector-icons";
import { colors, formatNaira } from "@waka/core";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Row, Text } from "@/components/ui";
import { markSeen } from "@/lib/first-run";
import { useSession } from "@/providers/session";

const tap = () => { if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {}); };

/** First-run intro: explains WAKA in four swipeable, playable slides. */
export default function Intro() {
  const { width } = useWindowDimensions();
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [page, setPage] = useState(0);
  const pages = 4;
  const { session } = useSession();
  const finish = async (to: "/welcome" | "/sign-up") => { await markSeen("intro"); router.replace(session ? "/" : to); };
  const go = (p: number) => { scroller.current?.scrollTo({ x: p * width, animated: true }); setPage(p); tap(); };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.white }}>
      <Row style={{ justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 6 }}>
        <Image source={require("../../../assets/images/logo-mark.png")} style={{ width: 44, height: 32 }} contentFit="contain" />
        {page < pages - 1 && <Pressable onPress={() => finish("/welcome")} hitSlop={12}><Text variant="label" style={{ color: colors.muted }}>Skip</Text></Pressable>}
      </Row>
      <ScrollView ref={scroller} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={16}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}>
        <Slide width={width}><Hello /></Slide>
        <Slide width={width}><MeterPlayground active={page === 1} /></Slide>
        <Slide width={width}><WalletStory active={page === 2} /></Slide>
        <Slide width={width}><RideOrDrive /></Slide>
      </ScrollView>
      <View style={{ padding: 20, gap: 14 }}>
        <Row gap={6} style={{ justifyContent: "center" }}>
          {Array.from({ length: pages }).map((_, i) => <Pressable key={i} onPress={() => go(i)} hitSlop={6}><View style={[s.dot, i === page && s.dotOn]} /></Pressable>)}
        </Row>
        {page < pages - 1
          ? <Button title={page === 0 ? "Show me how it works" : "Next"} icon="arrow-forward" onPress={() => go(page + 1)} />
          : session ? <Button title="Start using WAKA" icon="arrow-forward" onPress={() => finish("/welcome")} /> : <>
            <Button title="Create my free account" onPress={() => finish("/sign-up")} />
            <Button title="I already have an account" variant="ghost" onPress={() => finish("/welcome")} />
          </>}
      </View>
    </SafeAreaView>
  );
}

function Slide({ width, children }: { width: number; children: React.ReactNode }) {
  return <View style={{ width, paddingHorizontal: 24, justifyContent: "center" }}>{children}</View>;
}

// ------------------------------------------------------------------ 1. Hello
function Hello() {
  const drive = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(drive, { toValue: 1, duration: 3200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [drive]);
  return (
    <View style={{ gap: 22 }}>
      <Image source={require("../../../assets/images/logo.png")} style={{ width: 210, height: 166, alignSelf: "center" }} contentFit="contain" />
      <View style={s.road}>
        <View style={s.dash} />
        <Animated.View style={{ position: "absolute", top: 6, transform: [{ translateX: drive.interpolate({ inputRange: [0, 1], outputRange: [-20, 300] }) }] }}>
          <Ionicons name="car-sport" size={30} color={colors.primary} />
        </Animated.View>
      </View>
      <Text style={s.h1}>Rides with a fair, honest price.</Text>
      <Text style={s.p}>WAKA connects you with verified drivers near you. The fare is calculated automatically, so there's no bargaining and no surprises.</Text>
    </View>
  );
}

// ------------------------------------------------------------------ 2. Playable meter
const RATE = 30000; // ₦300 per active minute, in kobo
const SPEEDUP = 10;  // demo runs 10x faster than real time
const GRACE_MS = 3000;

function MeterPlayground({ active }: { active: boolean }) {
  const [moving, setMoving] = useState(true);
  const [activeMs, setActiveMs] = useState(0);
  const [stoppedFor, setStoppedFor] = useState(0);
  const drive = useRef(new Animated.Value(0)).current;
  const loopRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => {
      if (moving) { setActiveMs((a) => a + 250 * SPEEDUP); setStoppedFor(0); }
      else setStoppedFor((st) => {
        const next = st + 250;
        if (next <= GRACE_MS) setActiveMs((a) => a + 250 * SPEEDUP); // brief stop still counts
        return next;
      });
    }, 250);
    return () => clearInterval(t);
  }, [active, moving]);

  useEffect(() => {
    loopRef.current?.stop();
    if (moving && active) {
      loopRef.current = Animated.loop(Animated.timing(drive, { toValue: 1, duration: 2400, easing: Easing.linear, useNativeDriver: true }));
      drive.setValue(0);
      loopRef.current.start();
    }
  }, [moving, active, drive]);

  const state = moving ? "moving" : stoppedFor <= GRACE_MS ? "grace" : "paused";
  const fare = Math.round((activeMs / 60000) * RATE);
  const label = { moving: "Moving: meter running", grace: "Traffic light: still counting", paused: "Stopped: meter paused, you don't pay" }[state];
  const tone = { moving: colors.primary, grace: colors.warning, paused: "rgba(255,255,255,0.6)" }[state];

  return (
    <View style={{ gap: 16 }}>
      <Text style={s.kicker}>TRY IT · THE FARE METER</Text>
      <Text style={s.h1}>No haggling. Ever.</Text>
      <Text style={s.p}>You pay <Text style={{ fontWeight: "800", color: colors.dark }}>₦300 per minute of driving</Text>, worked out per second from GPS. Tap the button below to see what happens at a traffic light.</Text>
      <View style={s.meter}>
        <Row style={{ justifyContent: "space-between" }}>
          <Text variant="caption" style={{ color: "rgba(255,255,255,0.55)", fontWeight: "700", letterSpacing: 1 }}>LIVE FARE · DEMO 10× SPEED</Text>
          <View style={[s.stateDot, { backgroundColor: tone }]} />
        </Row>
        <Text style={{ color: colors.primary, fontSize: 46, fontWeight: "800", fontVariant: ["tabular-nums"], letterSpacing: -1 }}>{formatNaira(fare, { alwaysDecimals: true })}</Text>
        <Text style={{ color: tone, fontWeight: "700" }}>{label}</Text>
        <View style={[s.road, { backgroundColor: "#2A332F", marginTop: 6 }]}>
          <View style={[s.dash, { borderColor: "#46524D" }]} />
          <Animated.View style={{ position: "absolute", top: 6, transform: [{ translateX: drive.interpolate({ inputRange: [0, 1], outputRange: [-20, 300] }) }] }}>
            <Ionicons name="car-sport" size={30} color={moving ? colors.primary : colors.warning} />
          </Animated.View>
          {!moving && <View style={{ position: "absolute", right: 14, top: 4, flexDirection: "row", gap: 3 }}>
            <View style={[s.light, { backgroundColor: colors.danger }]} />
          </View>}
        </View>
      </View>
      <Button title={moving ? "🚦  Stop at a traffic light" : "🟢  Drive on"} variant={moving ? "dark" : "primary"} onPress={() => { tap(); setMoving(!moving); }} />
      <Text variant="caption" style={{ textAlign: "center" }}>Short stops keep the meter running so it doesn't flicker on and off. Long stops pause it.</Text>
    </View>
  );
}

// ------------------------------------------------------------------ 3. Wallet
function WalletStory({ active }: { active: boolean }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!active) { setStep(0); return; }
    const t = setInterval(() => setStep((x) => (x + 1) % 4), 1600);
    return () => clearInterval(t);
  }, [active]);
  const balance = [0, 500000, 500000 - 450000, 500000 - 450000][step];
  const items = [
    { icon: "add-circle" as const, text: "Fund your wallet once with Paystack: card, transfer or USSD", on: step >= 1 },
    { icon: "car-sport" as const, text: "Ride, then pay in one tap. A ₦4,500 trip comes straight out of your balance", on: step >= 2 },
    { icon: "cash" as const, text: "Your driver gets ₦4,050 instantly in their own WAKA wallet", on: step >= 3 },
  ];
  return (
    <View style={{ gap: 18 }}>
      <Text style={s.kicker}>THE WAKA WALLET</Text>
      <Text style={s.h1}>Pay in one tap.</Text>
      <View style={[s.meter, { backgroundColor: colors.mint }]}>
        <Row gap={8}><Ionicons name="wallet" size={18} color={colors.primaryDeep} /><Text variant="caption" style={{ fontWeight: "800", color: colors.primaryDeep }}>YOUR BALANCE</Text></Row>
        <Text style={{ fontSize: 40, fontWeight: "800", color: colors.dark, fontVariant: ["tabular-nums"] }}>{formatNaira(balance)}</Text>
        <Text variant="caption">{["Empty wallet", "+₦5,000 funded with Paystack", "−₦4,500 paid for your ride", "Paid. Your driver already has their share"][step]}</Text>
      </View>
      {items.map((it) => (
        <Row key={it.text} style={{ opacity: it.on ? 1 : 0.35, alignItems: "flex-start" }}>
          <Ionicons name={it.icon} size={22} color={it.on ? colors.primaryDeep : colors.muted} />
          <Text style={{ flex: 1, fontSize: 15.5 }}>{it.text}</Text>
        </Row>
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ 4. Ride or drive
function RideOrDrive() {
  return (
    <View style={{ gap: 16 }}>
      <Text style={s.kicker}>ONE APP, TWO WAYS</Text>
      <Text style={s.h1}>Ride or drive.</Text>
      {[
        { icon: "person" as const, title: "Ride", body: "Book in seconds, track your driver live, share your trip and use SOS any time." },
        { icon: "car-sport" as const, title: "Drive & earn", body: "Get verified, go online with one tap, keep 90% of every fare and withdraw to your bank." },
      ].map((c) => (
        <View key={c.title} style={s.option}>
          <View style={s.optionIcon}><Ionicons name={c.icon} size={26} color={colors.primaryDeep} /></View>
          <View style={{ flex: 1, gap: 2 }}><Text variant="heading">{c.title}</Text><Text>{c.body}</Text></View>
        </View>
      ))}
      <Row style={{ justifyContent: "center" }} gap={6}><Ionicons name="swap-horizontal" size={16} color={colors.muted} /><Text variant="caption">Switch between them any time with one account</Text></Row>
    </View>
  );
}

const s = StyleSheet.create({
  h1: { fontSize: 30, fontWeight: "800", color: colors.dark, letterSpacing: -0.8, lineHeight: 35 },
  p: { fontSize: 16, lineHeight: 23, color: colors.ink2 },
  kicker: { fontSize: 12, fontWeight: "800", letterSpacing: 1.2, color: colors.primaryDeep },
  road: { height: 42, borderRadius: 12, backgroundColor: colors.background, overflow: "hidden", justifyContent: "center" },
  dash: { borderTopWidth: 2, borderStyle: "dashed", borderColor: colors.line, marginHorizontal: 8 },
  meter: { backgroundColor: colors.dark, borderRadius: 24, padding: 18, gap: 6 },
  stateDot: { width: 10, height: 10, borderRadius: 5 },
  light: { width: 12, height: 12, borderRadius: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.line },
  dotOn: { width: 26, backgroundColor: colors.primary },
  option: { flexDirection: "row", gap: 14, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  optionIcon: { width: 52, height: 52, borderRadius: 16, backgroundColor: colors.mint, alignItems: "center", justifyContent: "center" },
});
