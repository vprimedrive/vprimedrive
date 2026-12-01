import * as Linking from "expo-linking";
import { useState } from "react";
import { Banner, Button, Field, Screen, Text } from "@/components/ui";
import { supabase } from "@/lib/supabase";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setError(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: Linking.createURL("/edit-profile?reset=1") });
    setBusy(false);
    if (error) setError(error.message); else setSent(true);
  }
  return (
    <Screen>
      <Text variant="title">Reset password</Text>
      <Text>We will email you a secure link to choose a new password.</Text>
      {sent ? <Banner tone="success" title="Check your inbox">If an account exists for {email}, a reset link is on its way.</Banner> : <>
        {error && <Banner tone="danger">{error}</Banner>}
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
        <Button title="Send reset link" onPress={submit} loading={busy} disabled={!email.includes("@")} />
      </>}
    </Screen>
  );
}
