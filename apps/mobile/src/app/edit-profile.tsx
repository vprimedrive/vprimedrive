import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable } from "react-native";
import { Avatar, Banner, Button, Field, Screen, Text } from "@/components/ui";
import { rpc, supabase } from "@/lib/supabase";
import { pickAndUpload, publicUrl } from "@/lib/upload";
import { useAppContext } from "@/providers/session";

export default function EditProfile() {
  const { reset } = useLocalSearchParams<{ reset?: string }>();
  const { data: ctx } = useAppContext();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (ctx) { setName(ctx.profile.full_name); setPhone(ctx.profile.phone ?? ""); } }, [ctx?.profile.id]);

  async function save() {
    setBusy(true);
    try {
      await rpc("update_my_profile", { p_full_name: name, p_phone: phone });
      if (password) { const { error } = await supabase.auth.updateUser({ password }); if (error) throw error; setPassword(""); }
      await qc.invalidateQueries({ queryKey: ["context"] });
      Alert.alert("Saved", "Your profile has been updated.");
    } catch (e) { Alert.alert("Couldn't save", (e as Error).message); } finally { setBusy(false); }
  }
  async function photo() {
    try {
      const up = await pickAndUpload("avatars", "avatar");
      if (!up) return;
      await rpc("update_my_profile", { p_avatar_url: up.path });
      qc.invalidateQueries({ queryKey: ["context"] });
    } catch (e) { Alert.alert("Upload failed", (e as Error).message); }
  }
  return (
    <Screen>
      {reset && <Banner tone="info" title="Choose a new password">Enter a new password below and save.</Banner>}
      <Pressable onPress={photo} style={{ alignItems: "center", gap: 8 }}>
        <Avatar name={name} uri={publicUrl("avatars", ctx?.profile.avatar_url)} size={88} />
        <Text variant="caption" style={{ fontWeight: "700" }}>Change photo</Text>
      </Pressable>
      <Field label="Full name" value={name} onChangeText={setName} />
      <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" hint={ctx?.profile.phone_verified ? "Verified" : "Not verified"} />
      <Field label="Email" value={ctx?.profile.email ?? ""} editable={false} />
      <Field label={reset ? "New password" : "Change password (optional)"} value={password} onChangeText={setPassword} secureTextEntry placeholder="At least 8 characters" />
      <Button title="Save changes" onPress={save} loading={busy} disabled={name.trim().length < 2 || (password.length > 0 && password.length < 8)} />
    </Screen>
  );
}
