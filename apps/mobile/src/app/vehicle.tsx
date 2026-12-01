import { colors, VEHICLE_CATEGORY_LABEL, type VehicleCategory } from "@vprime/core";
import { router } from "expo-router";
import { Image } from "expo-image";
import { Banner, Button, Card, KeyValue, Screen, Text } from "@/components/ui";
import { publicUrl } from "@/lib/upload";
import { useAppContext } from "@/providers/session";

export default function Vehicle() {
  const { data: ctx } = useAppContext();
  const v = ctx?.vehicle;
  const editable = ctx?.driver?.status === "incomplete" || ctx?.driver?.status === "rejected";
  if (!v) return <Screen><Text variant="title">No vehicle yet</Text><Button title="Add vehicle" onPress={() => router.push("/driver-register")} /></Screen>;
  const photo = publicUrl("vehicle-photos", v.photo_path);
  return (
    <Screen>
      {photo ? <Image source={{ uri: photo }} style={{ height: 180, borderRadius: 20, backgroundColor: colors.mint }} contentFit="cover" /> : null}
      <Text variant="title">{v.make} {v.model}</Text>
      <Card>
        <KeyValue k="Registration" v={v.plate_number} />
        <KeyValue k="Year" v={String(v.year)} />
        <KeyValue k="Colour" v={v.color} />
        <KeyValue k="Category" v={VEHICLE_CATEGORY_LABEL[v.category as VehicleCategory] ?? v.category} />
      </Card>
      {editable ? <Button title="Edit vehicle details" onPress={() => router.push("/driver-register")} />
        : <Banner tone="info">To change your vehicle after approval, contact support so we can re-verify the new vehicle's documents.</Banner>}
      <Button title="Contact support" variant="outline" onPress={() => router.push("/support")} />
    </Screen>
  );
}
