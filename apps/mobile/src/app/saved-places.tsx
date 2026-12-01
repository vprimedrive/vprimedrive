import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Alert } from "react-native";
import { Button, Card, Chip, EmptyState, Field, ListItem, Row, Screen, SectionTitle, Text } from "@/components/ui";
import { useBooking } from "@/hooks/use-booking";
import { searchPlaces } from "@/lib/maps";
import { supabase } from "@/lib/supabase";
import type { Place } from "@vprime/core";

export default function SavedPlaces() {
  const { pickup } = useBooking();
  const list = useQuery({ queryKey: ["saved_places"], queryFn: async () => (await supabase.from("saved_places").select("*").order("created_at")).data ?? [] });
  const [label, setLabel] = useState("Home");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  useEffect(() => { const t = setTimeout(async () => setResults(q.length >= 2 ? (await searchPlaces(q, pickup ?? undefined)).results : []), 300); return () => clearTimeout(t); }, [q]);

  async function add(p: Place) {
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from("saved_places").insert({ user_id: user!.id, label: label.trim() || "Saved", address: `${p.name}, ${p.address}`, lat: p.lat, lng: p.lng });
    if (error) return Alert.alert("Couldn't save", error.message);
    setQ(""); setResults([]); list.refetch();
  }
  async function remove(id: string) {
    await supabase.from("saved_places").delete().eq("id", id);
    list.refetch();
  }
  return (
    <Screen>
      <Text variant="title">Saved places</Text>
      {!list.data?.length ? <EmptyState icon="bookmark-outline" title="No saved places" body="Save Home, Work and favourites for one-tap booking." /> : (
        <Card style={{ paddingVertical: 4 }}>
          {list.data.map((p: any) => <ListItem key={p.id} icon="bookmark" title={p.label} subtitle={p.address} right={<Text variant="caption" style={{ color: "#E5484D", fontWeight: "700" }} onPress={() => remove(p.id)}>Remove</Text>} />)}
        </Card>
      )}
      <SectionTitle>Add a place</SectionTitle>
      <Row gap={8}>{["Home", "Work", "Gym", "School"].map((l) => <Chip key={l} label={l} selected={label === l} onPress={() => setLabel(l)} />)}</Row>
      <Field label="Label" value={label} onChangeText={setLabel} maxLength={40} />
      <Field label="Search address" value={q} onChangeText={setQ} placeholder="e.g. Ikeja City Mall" />
      {results.map((r) => <ListItem key={r.id} icon="add-circle-outline" title={r.name} subtitle={r.address} onPress={() => add(r)} />)}
    </Screen>
  );
}
