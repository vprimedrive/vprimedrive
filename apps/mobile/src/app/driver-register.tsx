import { Ionicons } from "@expo/vector-icons";
import { colors, DOCUMENT_LABEL, VEHICLE_CATEGORY_LABEL, type DocumentType, type VehicleCategory } from "@vprime/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { Banner, Button, Card, Chip, Field, Row, Screen, StatusChip, Text } from "@/components/ui";
import { rpc, supabase } from "@/lib/supabase";
import { pickAndUpload } from "@/lib/upload";
import { useAppContext } from "@/providers/session";

const STEPS = ["Personal", "ID & licence", "Vehicle", "Documents", "Review"];

export default function DriverRegister() {
  const { data: ctx } = useAppContext();
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const set = (k: string) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const checklist = useQuery({ queryKey: ["checklist"], enabled: Boolean(ctx), queryFn: () => rpc("driver_application_checklist", { uid: ctx!.profile.id }) });
  const docs = useQuery({ queryKey: ["my-docs"], queryFn: async () => (await supabase.from("driver_documents").select("*").order("created_at")).data ?? [] });

  useEffect(() => {
    if (!ctx) return;
    const d = ctx.driver ?? {}, v = ctx.vehicle ?? {};
    setF({
      full_name: ctx.profile.full_name ?? "", phone: ctx.profile.phone ?? "", residential_address: d.residential_address ?? "",
      government_id_type: d.government_id_type ?? "NIN", government_id_number: d.government_id_number ?? "", license_number: d.license_number ?? "",
      license_expiry: d.license_expiry ?? "", make: v.make ?? "", model: v.model ?? "", year: v.year ? String(v.year) : "", color: v.color ?? "",
      plate_number: v.plate_number ?? "", category: v.category ?? "economy",
    });
  }, [ctx?.profile.id]);

  const status = ctx?.driver?.status;
  if (status === "pending_review" || status === "approved" || status === "suspended") {
    return <Screen><StatusChip status={status} /><Text variant="title">Your application is {status.replace("_", " ")}</Text><Button title="View verification status" onPress={() => router.replace("/driver-status")} /></Screen>;
  }

  async function save(next: number) {
    setBusy(true); setError(null);
    try {
      const payload: Record<string, unknown> = { full_name: f.full_name, phone: f.phone, residential_address: f.residential_address,
        government_id_type: f.government_id_type, government_id_number: f.government_id_number, license_number: f.license_number,
        license_expiry: /^\d{4}-\d{2}-\d{2}$/.test(f.license_expiry) ? f.license_expiry : null };
      if (step >= 2 && f.make && f.model && f.plate_number) payload.vehicle = { make: f.make, model: f.model, year: Number(f.year), color: f.color, plate_number: f.plate_number, category: f.category };
      await rpc("save_driver_application", { p: payload });
      await qc.invalidateQueries({ queryKey: ["context"] });
      await checklist.refetch();
      setStep(next);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function upload(type: DocumentType, camera = false) {
    try {
      // All verification documents (including the vehicle photo) go to the private bucket for review.
      const up = await pickAndUpload("driver-documents", type, { camera });
      if (!up) return;
      await rpc("add_driver_document", { p_type: type, p_storage_path: up.path });
      docs.refetch(); checklist.refetch();
    } catch (e) { Alert.alert("Upload failed", (e as Error).message); }
  }
  async function submit() {
    setBusy(true); setError(null);
    try { await rpc("submit_driver_application"); await qc.invalidateQueries({ queryKey: ["context"] }); router.replace("/driver-status"); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const required: string[] = checklist.data?.required_documents ?? ["profile_photo", "government_id", "drivers_license", "vehicle_photo", "insurance"];
  const allDocs: DocumentType[] = [...new Set([...required, "vehicle_ownership", "other"])] as DocumentType[];
  const has = (t: string) => (docs.data ?? []).find((d: any) => d.document_type === t);
  const missing: string[] = checklist.data?.missing ?? [];

  return (
    <Screen>
      <Row gap={6}>{STEPS.map((s, i) => <View key={s} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? colors.primary : colors.line }} />)}</Row>
      <Text variant="caption" style={{ fontWeight: "700" }}>STEP {step + 1} OF {STEPS.length} · {STEPS[step].toUpperCase()}</Text>
      {status === "rejected" && <Banner tone="danger" title="Previous application not approved">{ctx?.driver?.rejection_reason ?? "Please update your details and resubmit."}</Banner>}
      {error && <Banner tone="danger">{error}</Banner>}

      {step === 0 && <>
        <Text variant="title">Personal information</Text>
        <Field label="Full name (as on your ID)" value={f.full_name} onChangeText={set("full_name")} />
        <Field label="Phone number" value={f.phone} onChangeText={set("phone")} keyboardType="phone-pad" />
        <Field label="Email" value={ctx?.profile.email ?? ""} editable={false} />
        <Field label="Residential address" value={f.residential_address} onChangeText={set("residential_address")} multiline />
        <Button title="Save & continue" onPress={() => save(1)} loading={busy} disabled={!f.full_name || !f.phone || !f.residential_address} />
      </>}
      {step === 1 && <>
        <Text variant="title">Identification</Text>
        <Text variant="label">Government ID type</Text>
        <Row gap={8} style={{ flexWrap: "wrap" }}>{["NIN", "Voters Card", "International Passport"].map((t) => <Chip key={t} label={t} selected={f.government_id_type === t} onPress={() => set("government_id_type")(t)} />)}</Row>
        <Field label="ID number" value={f.government_id_number} onChangeText={set("government_id_number")} />
        <Field label="Driving licence number" value={f.license_number} onChangeText={set("license_number")} autoCapitalize="characters" />
        <Field label="Licence expiry date" value={f.license_expiry} onChangeText={set("license_expiry")} placeholder="YYYY-MM-DD"
          error={f.license_expiry && !/^\d{4}-\d{2}-\d{2}$/.test(f.license_expiry) ? "Use the format YYYY-MM-DD" : f.license_expiry && new Date(f.license_expiry) < new Date() ? "This licence has expired" : null} />
        <Button title="Save & continue" onPress={() => save(2)} loading={busy} disabled={!f.government_id_number || !f.license_number || !/^\d{4}-\d{2}-\d{2}$/.test(f.license_expiry)} />
      </>}
      {step === 2 && <>
        <Text variant="title">Your vehicle</Text>
        <Row><View style={{ flex: 1 }}><Field label="Make" value={f.make} onChangeText={set("make")} placeholder="Toyota" /></View><View style={{ flex: 1 }}><Field label="Model" value={f.model} onChangeText={set("model")} placeholder="Corolla" /></View></Row>
        <Row><View style={{ flex: 1 }}><Field label="Year" value={f.year} onChangeText={set("year")} keyboardType="number-pad" maxLength={4} /></View><View style={{ flex: 1 }}><Field label="Colour" value={f.color} onChangeText={set("color")} /></View></Row>
        <Field label="Registration number" value={f.plate_number} onChangeText={set("plate_number")} autoCapitalize="characters" placeholder="LND-482-KJ" />
        <Text variant="label">Category</Text>
        <Row gap={8} style={{ flexWrap: "wrap" }}>{(Object.keys(VEHICLE_CATEGORY_LABEL) as VehicleCategory[]).map((c) => <Chip key={c} label={VEHICLE_CATEGORY_LABEL[c]} selected={f.category === c} onPress={() => set("category")(c)} />)}</Row>
        <Button title="Save & continue" onPress={() => save(3)} loading={busy} disabled={!f.make || !f.model || f.year.length !== 4 || !f.color || !f.plate_number} />
      </>}
      {step === 3 && <>
        <Text variant="title">Upload documents</Text>
        <Text>Clear photos or scans. Documents are private — only VPrime reviewers can see them.</Text>
        {allDocs.map((t) => {
          const d = has(t);
          return (
            <Card key={t}>
              <Row>
                <Ionicons name={d ? "checkmark-circle" : "document-outline"} size={24} color={d ? colors.primaryDeep : colors.muted} />
                <View style={{ flex: 1 }}><Text variant="label">{DOCUMENT_LABEL[t]}{required.includes(t) ? " *" : ""}</Text><Text variant="caption">{d ? `Uploaded · ${d.status}` : required.includes(t) ? "Required" : "Optional"}</Text></View>
              </Row>
              <Row><Button size="sm" variant="outline" icon="camera-outline" title="Camera" style={{ flex: 1 }} onPress={() => upload(t, true)} /><Button size="sm" variant="outline" icon="images-outline" title={d ? "Replace" : "Library"} style={{ flex: 1 }} onPress={() => upload(t)} /></Row>
            </Card>
          );
        })}
        <Button title="Continue to review" onPress={() => setStep(4)} />
      </>}
      {step === 4 && <>
        <Text variant="title">Review & submit</Text>
        {missing.length ? <Banner tone="warning" title="Still needed">{missing.map((m) => m.replace("document:", "").replace(/_/g, " ")).join(", ")}</Banner>
          : <Banner tone="success" title="Everything looks complete">Submit your application for review. Most applications are reviewed within 24 hours.</Banner>}
        <Card>
          <Text variant="label">{f.full_name}</Text><Text variant="caption">{f.phone} · {f.residential_address}</Text>
          <Text variant="caption">{f.government_id_type} {f.government_id_number} · Licence {f.license_number} (exp. {f.license_expiry})</Text>
          <Text variant="caption">{f.color} {f.make} {f.model} {f.year} · {f.plate_number}</Text>
        </Card>
        <Button title="Submit application" onPress={submit} loading={busy} disabled={missing.length > 0} />
      </>}
      {step > 0 && <Button title="Back" variant="ghost" onPress={() => setStep(step - 1)} />}
    </Screen>
  );
}
