import { router } from "expo-router";
import { useState } from "react";
import { Banner, Button, Field, Screen, Text } from "@/components/ui";
import { supabase } from "@/lib/supabase";

export default function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      if (/confirm/i.test(error.message)) return router.push({ pathname: "/verify", params: { email: email.trim() } });
      return setError(error.message);
    }
    router.replace("/");
  }
  return (
    <Screen>
      <Text variant="title">Welcome back</Text>
      <Text>Sign in to ride or drive.</Text>
      {error && <Banner tone="danger">{error}</Banner>}
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="you@example.com" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" placeholder="••••••••" />
      <Button title="Sign in" onPress={submit} loading={busy} disabled={!email || !password} />
      <Button title="Forgot password?" variant="ghost" onPress={() => router.push("/forgot-password")} />
      <Button title="New here? Create an account" variant="ghost" onPress={() => router.replace("/sign-up")} />
    </Screen>
  );
}
