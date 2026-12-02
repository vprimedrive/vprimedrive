import { Ionicons } from "@expo/vector-icons";
import { colors } from "@waka/core";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Modal, Pressable, ScrollView, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Avatar, Banner, Button, Card, Chip, EmptyState, Field, LoadingState, Row, Screen, SectionTitle, Text } from "@/components/ui";
import { ChildBadge, FamilyRideCard } from "@/components/family";
import { useBooking } from "@/hooks/use-booking";
import { MAX_FAMILY, RELATIONSHIPS, relationshipLabel, firstName, useFamily, useFamilyRides, type FamilyContact, type Relationship } from "@/hooks/use-family";
import { rpc } from "@/lib/supabase";

type Draft = { id: string | null; full_name: string; phone: string; relationship: Relationship; is_child: boolean; notes: string };
const blank: Draft = { id: null, full_name: "", phone: "", relationship: "child", is_child: true, notes: "" };

/** Family & friends: save up to 3 people and book rides for them — e.g. the school run. */
export default function Family() {
  const family = useFamily();
  const rides = useFamilyRides();
  const booking = useBooking();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const list = family.data ?? [];
  const full = list.length >= MAX_FAMILY;

  function bookFor(c: FamilyContact) {
    booking.setRider(c);
    booking.setDropoff(null);
    router.push({ pathname: "/book", params: { field: "pickup" } });
  }
  async function save() {
    if (!draft) return;
    if (draft.full_name.trim().length < 2) return Alert.alert("Name needed", "Enter the person's name.");
    if (draft.phone && !/^\+?[0-9 ]{7,20}$/.test(draft.phone.trim())) return Alert.alert("Check the phone number", "Use digits only, e.g. 0803 123 4567.");
    setBusy(true);
    try {
      await rpc("save_trusted_contact", { p_id: draft.id, p_full_name: draft.full_name, p_phone: draft.phone, p_relationship: draft.relationship, p_is_child: draft.is_child, p_notes: draft.notes });
      await qc.invalidateQueries({ queryKey: ["family"] });
      qc.invalidateQueries({ queryKey: ["context"] });
      setDraft(null);
    } catch (e) { Alert.alert("Couldn't save", (e as Error).message); } finally { setBusy(false); }
  }
  function remove(c: FamilyContact) {
    Alert.alert(`Remove ${firstName(c.full_name)}?`, "You can add them again later. Past trips stay in your history.", [
      { text: "Keep", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        try { await rpc("delete_trusted_contact", { p_id: c.id }); await qc.invalidateQueries({ queryKey: ["family"] }); setDraft(null); }
        catch (e) { Alert.alert("Couldn't remove", (e as Error).message); }
      } },
    ]);
  }

  if (family.isLoading) return <LoadingState />;
  return (
    <Screen>
      <Card tone="dark">
        <Row><Ionicons name="people" size={26} color={colors.primary} /><Text variant="heading" style={{ color: colors.white, flex: 1 }}>Book rides for the people you love</Text></Row>
        <Text style={{ color: "rgba(255,255,255,0.75)" }}>Save up to {MAX_FAMILY} people — your kids, parents or friends. Book a ride for them any time, from wherever they are, and pay from your WAKA account.</Text>
        <Row gap={14} style={{ flexWrap: "wrap" }}>
          {[["school-outline", "School runs"], ["navigate-outline", "Live tracking"], ["keypad-outline", "Pickup code"]].map(([i, l]) => (
            <Row key={l} gap={6}><Ionicons name={i as any} size={15} color={colors.primary} /><Text variant="caption" style={{ color: colors.white, fontWeight: "700" }}>{l}</Text></Row>
          ))}
        </Row>
      </Card>

      {Boolean(rides.data?.length) && <>
        <SectionTitle>Rides in progress</SectionTitle>
        {rides.data!.map((r) => <FamilyRideCard key={r.id} ride={r} />)}
      </>}

      <SectionTitle action={<Text variant="caption" style={{ fontWeight: "700" }}>{list.length}/{MAX_FAMILY}</Text>}>Your people</SectionTitle>
      {!list.length ? (
        <EmptyState icon="people-outline" title="No one saved yet" body="Add your child for school runs, or a parent who needs a lift. You'll be able to book for them in one tap." />
      ) : list.map((c) => (
        <Card key={c.id}>
          <Row>
            <Avatar name={c.full_name} size={50} />
            <View style={{ flex: 1, gap: 2 }}>
              <Row gap={6}><Text variant="heading" style={{ flexShrink: 1 }} numberOfLines={1}>{c.full_name}</Text>{c.is_child && <ChildBadge />}</Row>
              <Text variant="caption">{relationshipLabel(c.relationship)}{c.phone ? ` · ${c.phone}` : " · no phone"}</Text>
              {c.notes && <Text variant="caption" numberOfLines={2}><Ionicons name="document-text-outline" size={12} /> {c.notes}</Text>}
            </View>
            <Pressable accessibilityLabel={`Edit ${c.full_name}`} hitSlop={10} onPress={() => setDraft({ id: c.id, full_name: c.full_name, phone: c.phone ?? "", relationship: c.relationship, is_child: c.is_child, notes: c.notes ?? "" })}>
              <Ionicons name="create-outline" size={22} color={colors.muted} />
            </Pressable>
          </Row>
          <Button title={`Book a ride for ${firstName(c.full_name)}`} icon="car-sport" size="md" onPress={() => bookFor(c)} />
        </Card>
      ))}
      {full ? <Banner tone="info" icon="information-circle-outline">You've saved {MAX_FAMILY} people, the maximum. Remove someone to add a new person.</Banner>
        : <Button title={list.length ? "Add another person" : "Add a person"} icon="person-add" variant={list.length ? "outline" : "primary"} onPress={() => setDraft({ ...blank })} />}

      <SectionTitle>How it keeps them safe</SectionTitle>
      <Card style={{ gap: 12 }}>
        <Step icon="keypad" title="A secret 4-digit code for every ride" body="Share it with the rider only. The driver must enter it before the trip can start, so your child only gets into the right car." />
        <Step icon="navigate" title="Follow the ride live" body="See the car on the map from pickup to drop-off, with the driver's name, photo and plate number." />
        <Step icon="wallet" title="You pay, they don't" body="The fare is metered by GPS and charged to you — no cash, no haggling with the driver." />
        <Step icon="shield-checkmark" title="SOS on every trip" body="You and the rider can reach WAKA safety or emergency services at any time." />
      </Card>

      <Modal visible={Boolean(draft)} transparent animationType="slide" onRequestClose={() => setDraft(null)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(17,22,20,0.4)" }}>
          <SafeAreaView edges={["bottom"]} style={{ backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: "92%" }}>
            {draft && <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 12 }}>
              <Text variant="title" style={{ fontSize: 22 }}>{draft.id ? `Edit ${firstName(draft.full_name)}` : "Add a person"}</Text>
              <Text variant="caption" style={{ fontWeight: "700" }}>WHO ARE THEY TO YOU?</Text>
              <Row gap={8} style={{ flexWrap: "wrap" }}>
                {RELATIONSHIPS.map((r) => <Chip key={r.key} label={r.label} icon={r.icon as any} selected={draft.relationship === r.key}
                  onPress={() => setDraft({ ...draft, relationship: r.key, is_child: r.key === "child" ? true : draft.relationship === "child" ? false : draft.is_child })} />)}
              </Row>
              <Field label="Full name" value={draft.full_name} onChangeText={(full_name) => setDraft({ ...draft, full_name })} placeholder="e.g. Ada Okafor" maxLength={80} autoCapitalize="words" />
              <Field label="Phone number (optional)" value={draft.phone} onChangeText={(phone) => setDraft({ ...draft, phone })} placeholder="0803 123 4567" keyboardType="phone-pad" maxLength={20}
                hint="The driver can call this number at pickup. Leave empty for young children." />
              <Row style={{ justifyContent: "space-between" }}>
                <View style={{ flex: 1 }}><Text variant="label">This rider is a child</Text><Text variant="caption">Drivers are told they're picking up a child.</Text></View>
                <Switch value={draft.is_child || draft.relationship === "child"} disabled={draft.relationship === "child"} onValueChange={(is_child) => setDraft({ ...draft, is_child })}
                  trackColor={{ true: colors.primary, false: colors.line }} thumbColor={colors.white} />
              </Row>
              <Field label="Note for the driver (optional)" value={draft.notes} onChangeText={(notes) => setDraft({ ...draft, notes })} placeholder="e.g. Greenfield School, blue uniform, wait at the main gate" maxLength={200} multiline />
              <Button title={draft.id ? "Save changes" : "Save person"} onPress={save} loading={busy} />
              {draft.id && <Button title="Remove" variant="ghost" onPress={() => remove(list.find((c) => c.id === draft.id)!)} />}
              <Button title="Cancel" variant="ghost" onPress={() => setDraft(null)} />
            </ScrollView>}
          </SafeAreaView>
        </View>
      </Modal>
    </Screen>
  );
}

function Step({ icon, title, body }: { icon: string; title: string; body: string }) {
  return (
    <Row style={{ alignItems: "flex-start" }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.mint, alignItems: "center", justifyContent: "center" }}><Ionicons name={icon as any} size={18} color={colors.primaryDeep} /></View>
      <View style={{ flex: 1 }}><Text variant="label">{title}</Text><Text variant="caption">{body}</Text></View>
    </Row>
  );
}
