import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Banner, Button, Card, Field, Screen, Text } from "@/components/ui";
import { rpc, supabase } from "@/lib/supabase";

/** Email verification (link) and optional phone verification (SMS OTP, when an SMS provider is configured in Supabase). */
export default function Verify() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  const [msg, setMsg] = useState<{ tone: "success" | "danger" | "info"; text: string } | null>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [stage, setStage] = useState<"idle" | "sent">("idle");

  async function resend() {
    if (!email) return;
    const { error } = await supabase.auth.resend({ type: "signup", email });
    setMsg(error ? { tone: "danger", text: error.message } : { tone: "success", text: "Verification email sent again." });
  }
  async function sendOtp() {
    const { error } = await supabase.auth.updateUser({ phone: phone.replace(/\s/g, "") });
    if (error) return setMsg({ tone: "danger", text: `${error.message}. Phone verification needs an SMS provider (e.g. Twilio/Termii) in Supabase Auth settings.` });
    setStage("sent");
    setMsg({ tone: "info", text: "Enter the 6-digit code we sent." });
  }
  async function confirmOtp() {
    const { error } = await supabase.auth.verifyOtp({ phone: phone.replace(/\s/g, ""), token: code, type: "phone_change" });
    if (error) return setMsg({ tone: "danger", text: error.message });
    await rpc("sync_phone_verification");
    setMsg({ tone: "success", text: "Phone number verified." });
  }
  return (
    <Screen>
      <Text variant="title">Verify your account</Text>
      {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
      <Card>
        <Text variant="heading">Email</Text>
        <Text>{email ? `We sent a confirmation link to ${email}. Open it on this phone, then sign in.` : "Open the confirmation link we emailed you, then sign in."}</Text>
        {email && <Button title="Resend email" variant="outline" size="md" onPress={resend} />}
        <Button title="I've confirmed — sign in" size="md" onPress={() => router.replace("/sign-in")} />
      </Card>
      <Card>
        <Text variant="heading">Phone (optional)</Text>
        <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+2348012345678" />
        {stage === "sent" && <Field label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />}
        <Button title={stage === "sent" ? "Verify code" : "Send code"} variant="outline" size="md" onPress={stage === "sent" ? confirmOtp : sendOtp} disabled={!phone} />
        <Text variant="caption">Requires being signed in and an SMS provider configured in Supabase.</Text>
      </Card>
    </Screen>
  );
}
