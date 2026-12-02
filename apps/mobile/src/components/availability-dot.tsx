import { View } from "react-native";
import { Row, Text } from "@/components/ui";
import { AVAILABILITY, type Availability } from "@/hooks/use-chat";

export function AvailabilityTag({ value, extra }: { value?: Availability | null; extra?: string }) {
  const a = AVAILABILITY[value ?? "offline"];
  return (
    <Row gap={5}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: a.color }} />
      <Text variant="caption" style={{ fontWeight: "700", color: value === "online" ? "#04946F" : undefined }}>{a.label}{extra ? ` · ${extra}` : ""}</Text>
    </Row>
  );
}
