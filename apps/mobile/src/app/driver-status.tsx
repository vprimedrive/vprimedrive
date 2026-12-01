import { Ionicons } from "@expo/vector-icons";
import { colors, DOCUMENT_LABEL, DRIVER_STATUS_LABEL, type DocumentType, type DriverStatus } from "@vprime/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, View } from "react-native";
import { Banner, Button, Card, Row, Screen, StatusChip, Text } from "@/components/ui";
import { rpc, supabase } from "@/lib/supabase";
import { useAppContext } from "@/providers/session";

const TIMELINE: DriverStatus[] = ["incomplete", "pending_review", "approved"];

export default function DriverStatusScreen() {
  const { data: ctx, refetch } = useAppContext();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const docs = useQuery({ queryKey: ["my-docs"], queryFn: async () => (await supabase.from("driver_documents").select("*").order("created_at")).data ?? [] });
  useFocusEffect(useCallback(() => { refetch(); docs.refetch(); }, [refetch, docs.refetch]));
  const st = (ctx?.driver?.status ?? "incomplete") as DriverStatus;
  const idx = TIMELINE.indexOf(st);

  async function startDriving() {
    setBusy(true);
    try { await rpc("set_active_mode", { p_mode: "driver" }); await qc.invalidateQueries({ queryKey: ["context"] }); router.replace("/(driver)"); }
    catch (e) { Alert.alert("Can't switch", (e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen>
      <StatusChip status={st} label={DRIVER_STATUS_LABEL[st]} />
      <Text variant="title">{st === "approved" ? "You're approved to drive" : st === "pending_review" ? "Application under review" : st === "rejected" ? "Application not approved" : st === "suspended" ? "Driver account suspended" : "Finish your application"}</Text>
      <Text>{st === "approved" ? "Switch to Driver Mode and go online to start receiving ride requests."
        : st === "pending_review" ? "Our team is verifying your documents. You'll get a notification when there's a decision. You can keep riding as a passenger meanwhile."
        : st === "rejected" || st === "suspended" ? ctx?.driver?.rejection_reason ?? "Contact support for details." : "Complete all steps and upload your documents to submit."}</Text>
      {st !== "rejected" && st !== "suspended" && (
        <Card>
          {TIMELINE.map((s, i) => (
            <Row key={s} style={{ paddingVertical: 6 }}>
              <Ionicons name={i < idx || st === "approved" ? "checkmark-circle" : i === idx ? "ellipse" : "ellipse-outline"} size={22} color={i <= idx ? colors.primaryDeep : colors.line} />
              <Text variant="label" style={{ color: i <= idx ? colors.dark : colors.muted }}>{s === "incomplete" ? "Application" : s === "pending_review" ? "Document review" : "Approved — ready to drive"}</Text>
            </Row>
          ))}
        </Card>
      )}
      {st === "approved" && <Button title="Switch to Driver Mode" icon="car-sport" onPress={startDriving} loading={busy} />}
      {(st === "incomplete" || st === "rejected") && <Button title={st === "rejected" ? "Update & resubmit" : "Continue application"} onPress={() => router.push("/driver-register")} />}
      {st === "suspended" && <Button title="Contact support" variant="outline" onPress={() => router.push("/support")} />}
      <Text variant="heading">Documents</Text>
      {(docs.data ?? []).map((d: any) => (
        <Card key={d.id}>
          <Row style={{ justifyContent: "space-between" }}><Text variant="label">{DOCUMENT_LABEL[d.document_type as DocumentType]}</Text><StatusChip status={d.status} /></Row>
          {d.review_note && <Banner tone="warning">{d.review_note}</Banner>}
        </Card>
      ))}
      {!docs.data?.length && <Text variant="caption">No documents uploaded yet.</Text>}
      <Button title="Back to passenger mode" variant="ghost" onPress={() => router.replace("/(passenger)")} />
    </Screen>
  );
}
