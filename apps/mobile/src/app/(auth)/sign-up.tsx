import * as Linking from "expo-linking";
import { router } from "expo-router";
import { useState } from "react";
import { Banner, Button, Field, Screen, Text } from "@/components/ui";
import { supabase } from "@/lib/supabase";

export default function SignUp() {
  const [form, setForm] = useState({ full_name: "", email: "", phone: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm({ ...form, [k]: v });
  const valid = form.full_name.trim().length >= 2 && /\S+@\S+\.\S+/.test(form.email) && form.password.length >= 8;

  async function submit() {
    setBusy(true); setError(null);
    const { data, error } = await supabase.auth.signUp({
      email: form.email.trim(), password: form.password,
      options: { data: { full_name: form.full_name.trim(), phone: form.phone.trim() }, emailRedirectTo: Linking.createURL("/") },
    });
    setBusy(false);
    if (error) return setError(error.message);
    if (!data.session) return router.replace({ pathname: "/verify", params: { email: form.email.trim() } });
    router.replace("/onboarding");
  }
  return (
    <Screen>
      <Text variant="title">Create your account</Text>
      <Text>One account for riding and driving.</Text>
      {error && <Banner tone="danger">{error}</Banner>}
      <Field label="Full name" value={form.full_name} onChangeText={set("full_name")} autoComplete="name" placeholder="Adaeze Okafor" />
      <Field label="Email" value={form.email} onChangeText={set("email")} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="you@example.com" />
      <Field label="Phone number" value={form.phone} onChangeText={set("phone")} keyboardType="phone-pad" autoComplete="tel" placeholder="+234 801 234 5678" hint="Used by your driver or passenger during trips" />
      <Field label="Password" value={form.password} onChangeText={set("password")} secureTextEntry autoComplete="new-password" placeholder="At least 8 characters"
        error={form.password && form.password.length < 8 ? "Use at least 8 characters" : null} />
      <Button title="Create account" onPress={submit} loading={busy} disabled={!valid} />
      <Text variant="caption" style={{ textAlign: "center" }}>By continuing you agree to the VPrime Drive Terms and Privacy Policy.</Text>
    </Screen>
  );
}
