import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { Card, EmptyState, Row, Screen, SectionTitle, Stars, Text } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { useAppContext, useSession } from "@/providers/session";

export default function Ratings() {
  const { session } = useSession();
  const { data: ctx } = useAppContext();
  const q = useQuery({ queryKey: ["ratings"], queryFn: async () => (await supabase.from("ratings").select("*").order("created_at", { ascending: false }).limit(100)).data ?? [] });
  const received = (q.data ?? []).filter((r: any) => r.ratee_id === session?.user.id);
  const given = (q.data ?? []).filter((r: any) => r.rater_id === session?.user.id);
  const avg = received.length ? received.reduce((a: number, r: any) => a + r.score, 0) / received.length : 5;
  return (
    <Screen>
      <Text variant="title">Ratings & reviews</Text>
      <Card tone="mint"><Row style={{ justifyContent: "space-between" }}><Text variant="heading">Your rating</Text><Stars value={ctx?.profile.active_mode === "driver" ? ctx?.driver?.rating_avg ?? avg : avg} size={20} /></Row><Text variant="caption">{received.length} ratings received</Text></Card>
      <SectionTitle>Received</SectionTitle>
      {!received.length ? <EmptyState icon="star-outline" title="No ratings yet" /> : received.map((r: any) => (
        <Card key={r.id}><Row gap={2}>{[1, 2, 3, 4, 5].map((n) => <Ionicons key={n} name={n <= r.score ? "star" : "star-outline"} size={16} color="#F5B400" />)}</Row>
          {r.comment && <Text>“{r.comment}”</Text>}<Text variant="caption">From a {r.rater_role} · {new Date(r.created_at).toLocaleDateString("en-NG")}</Text></Card>
      ))}
      <SectionTitle>Given</SectionTitle>
      {given.slice(0, 20).map((r: any) => <Card key={r.id}><Text variant="label">{r.score}★ {r.comment ? `· ${r.comment}` : ""}</Text><Text variant="caption">{new Date(r.created_at).toLocaleDateString("en-NG")}</Text></Card>)}
    </Screen>
  );
}
