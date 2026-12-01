import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Linking } from "react-native";
import { Banner, Button, Card, Chip, Field, ListItem, Row, Screen, SectionTitle, StatusChip, Text } from "@/components/ui";
import { rpc, supabase } from "@/lib/supabase";

const CATEGORIES = [["general", "General"], ["payment", "Payment"], ["trip", "Trip"], ["safety", "Safety"], ["account", "Account"], ["report_user", "Report a user"]] as const;
const FAQ = [
  ["How is my fare calculated?", "Fare = active driving seconds ÷ 60 × the per-minute rate (default ₦300). The meter runs while the vehicle moves; short stops (like traffic lights) don't interrupt it, but long stationary periods are not charged."],
  ["Can my driver change the fare?", "No. Fares are calculated by VPrime's servers from verified GPS data. Drivers and passengers never negotiate."],
  ["My payment failed", "You can retry from the Payments tab. You are never charged twice — every payment is verified server-side."],
  ["How do I become a driver?", "Profile → Register as a driver. Upload your documents; Driver Mode unlocks after approval."],
];

export default function Support() {
  const settings = useQuery({ queryKey: ["app_settings"], queryFn: async () => Object.fromEntries(((await supabase.from("app_settings").select("key,value")).data ?? []).map((r) => [r.key, r.value])) });
  const tickets = useQuery({ queryKey: ["tickets"], queryFn: async () => (await supabase.from("support_tickets").select("*").order("created_at", { ascending: false })).data ?? [] });
  const [cat, setCat] = useState<string>("general");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const phone = String(settings.data?.support_phone ?? "");
  const sos = String(settings.data?.emergency_number ?? "112");

  async function submit() {
    setBusy(true);
    try { await rpc("create_support_ticket", { p_category: cat, p_subject: subject, p_message: message }); setSubject(""); setMessage(""); tickets.refetch(); Alert.alert("Sent", "Our support team will respond soon."); }
    catch (e) { Alert.alert("Couldn't send", (e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Screen>
      <Text variant="title">Help & support</Text>
      <Card tone="dark">
        <Text style={{ color: "#fff", fontWeight: "800", fontSize: 17 }}>Emergency assistance</Text>
        <Text style={{ color: "rgba(255,255,255,0.7)" }}>In danger? Call emergency services. During a trip, use the shield button for SOS.</Text>
        <Button title={`Call ${sos}`} icon="call" variant="danger" onPress={() => Linking.openURL(`tel:${sos}`)} />
      </Card>
      {phone ? <Button title={`Call support ${phone}`} icon="headset-outline" variant="outline" onPress={() => Linking.openURL(`tel:${phone.replace(/\s/g, "")}`)} /> : null}
      <SectionTitle>Common questions</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {FAQ.map(([q, a], i) => <ListItem key={q} icon="help-circle-outline" title={q} subtitle={open === i ? a : undefined} onPress={() => setOpen(open === i ? null : i)} />)}
      </Card>
      <SectionTitle>Contact us</SectionTitle>
      <Row gap={8} style={{ flexWrap: "wrap" }}>{CATEGORIES.map(([k, l]) => <Chip key={k} label={l} selected={cat === k} onPress={() => setCat(k)} />)}</Row>
      {cat === "safety" && <Banner tone="danger">Safety reports are marked urgent and alert our team immediately.</Banner>}
      <Field label="Subject" value={subject} onChangeText={setSubject} />
      <Field label="Message" value={message} onChangeText={setMessage} multiline style={{ minHeight: 100, textAlignVertical: "top", paddingTop: 12, height: undefined }} />
      <Button title="Send" onPress={submit} loading={busy} disabled={subject.trim().length < 3 || message.trim().length < 3} />
      {Boolean(tickets.data?.length) && <SectionTitle>Your tickets</SectionTitle>}
      {(tickets.data ?? []).map((t: any) => (
        <Card key={t.id}><Row style={{ justifyContent: "space-between" }}><Text variant="label" style={{ flex: 1 }}>{t.subject}</Text><StatusChip status={t.status} /></Row>
          {t.resolution && <Text>↳ {t.resolution}</Text>}<Text variant="caption">{new Date(t.created_at).toLocaleString("en-NG")}</Text></Card>
      ))}
    </Screen>
  );
}
