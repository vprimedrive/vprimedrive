import * as ImagePicker from "expo-image-picker";
import { supabase } from "./supabase";

/** Pick an image (camera or library) and upload it to `bucket/<uid>/<name>`. Returns the storage path. */
export async function pickAndUpload(bucket: "avatars" | "vehicle-photos" | "driver-documents", name: string, opts: { camera?: boolean } = {}) {
  const perm = opts.camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error("Permission is required to add a photo");
  const res = opts.camera
    ? await ImagePicker.launchCameraAsync({ quality: 0.7, allowsEditing: true })
    : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7, allowsEditing: true });
  if (res.canceled || !res.assets?.[0]) return null;
  const asset = res.assets[0];
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required");
  const ext = (asset.mimeType?.split("/")[1] ?? "jpg").replace("jpeg", "jpg");
  const path = `${user.id}/${name}-${Date.now()}.${ext}`;
  const body = await (await fetch(asset.uri)).arrayBuffer();
  const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType: asset.mimeType ?? "image/jpeg", upsert: true });
  if (error) throw new Error(error.message);
  return { path, localUri: asset.uri };
}

export function publicUrl(bucket: "avatars" | "vehicle-photos", path?: string | null) {
  if (!path) return null;
  if (path.startsWith("http")) return path;
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}
