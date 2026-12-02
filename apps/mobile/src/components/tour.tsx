import { Ionicons } from "@expo/vector-icons";
import { colors } from "@waka/core";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Modal, Pressable, StyleSheet, View } from "react-native";
import { hasSeen, markSeen } from "@/lib/first-run";
import type { IconName } from "./ui";
import { Button, Row, Text } from "./ui";

export interface TourStep {
  icon: IconName;
  title: string;
  body: string;
  /** Where the tip card sits, near the thing it explains. */
  at: "top" | "middle" | "bottom";
  /** Optional arrow pointing up or down at the feature. */
  arrow?: "up" | "down";
}

/**
 * First-visit guided tour: a short series of friendly tips over the screen.
 * Shown once per device (replayable from Profile → How WAKA works).
 */
export function Tour({ id, steps, delay = 900 }: { id: string; steps: TourStep[]; delay?: number }) {
  const [visible, setVisible] = useState(false);
  const [i, setI] = useState(0);
  const anim = useRef(new Animated.Value(0)).current;
  const bounce = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    hasSeen(id).then((seen) => { if (!seen) t = setTimeout(() => setVisible(true), delay); });
    return () => clearTimeout(t);
  }, [id, delay]);

  useEffect(() => {
    if (!visible) return;
    anim.setValue(0);
    Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 7 }).start();
  }, [i, visible, anim]);

  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bounce, { toValue: 1, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(bounce, { toValue: 0, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [bounce]);

  if (!visible) return null;
  const step = steps[i];
  const last = i === steps.length - 1;
  const close = () => { setVisible(false); markSeen(id); };
  const justify = step.at === "top" ? "flex-start" : step.at === "bottom" ? "flex-end" : "center";
  const arrowY = bounce.interpolate({ inputRange: [0, 1], outputRange: [0, step.arrow === "up" ? -8 : 8] });

  return (
    <Modal transparent visible animationType="fade" onRequestClose={close}>
      <View style={[s.backdrop, { justifyContent: justify }]}>
        <Animated.View style={{ opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }, { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] }}>
          {step.arrow === "up" && <Animated.View style={[s.arrow, { transform: [{ translateY: arrowY }] }]}><Ionicons name="caret-up" size={28} color={colors.white} /></Animated.View>}
          <View style={s.card}>
            <Row style={{ justifyContent: "space-between" }}>
              <View style={s.icon}><Ionicons name={step.icon} size={24} color={colors.primaryDeep} /></View>
              <Pressable onPress={close} hitSlop={10}><Text variant="caption" style={{ fontWeight: "700" }}>Skip tour</Text></Pressable>
            </Row>
            <Text variant="heading" style={{ fontSize: 20 }}>{step.title}</Text>
            <Text style={{ fontSize: 15.5, lineHeight: 22 }}>{step.body}</Text>
            <Row style={{ justifyContent: "space-between", marginTop: 6 }}>
              <Row gap={6}>{steps.map((_, j) => <View key={j} style={[s.dot, j === i && s.dotOn]} />)}</Row>
              <Row gap={8}>
                {i > 0 && <Button title="Back" variant="ghost" size="sm" onPress={() => setI(i - 1)} />}
                <Button title={last ? "Got it!" : "Next"} size="sm" icon={last ? "checkmark" : "arrow-forward"} onPress={() => (last ? close() : setI(i + 1))} />
              </Row>
            </Row>
          </View>
          {step.arrow === "down" && <Animated.View style={[s.arrow, { transform: [{ translateY: arrowY }] }]}><Ionicons name="caret-down" size={28} color={colors.white} /></Animated.View>}
        </Animated.View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(17,22,20,0.62)", padding: 20, paddingVertical: 90 },
  card: { backgroundColor: colors.white, borderRadius: 24, padding: 20, gap: 10, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 24, elevation: 12 },
  icon: { width: 46, height: 46, borderRadius: 14, backgroundColor: colors.mint, alignItems: "center", justifyContent: "center" },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.line },
  dotOn: { width: 22, backgroundColor: colors.primary },
  arrow: { alignItems: "center", marginVertical: -4 },
});
