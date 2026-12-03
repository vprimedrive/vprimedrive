import { useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import { router } from 'expo-router';
import type { MeUser } from '@gist/shared';
import { api, ApiError } from '@/api/client';
import { useAuth } from '@/store/auth';
import { Button, Input, Row, Text } from '@/components/ui';
import { space, useTheme } from '@/theme';

function Choice<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space(2), flexWrap: 'wrap' }}>
      {options.map(([v, label]) => (
        <Button key={v} title={label} variant={v === value ? 'primary' : 'secondary'} onPress={() => onChange(v)} style={{ minWidth: 96 }} accessibilityState={{ selected: v === value }} />
      ))}
    </View>
  );
}

export default function EditProfile() {
  const t = useTheme();
  const user = useAuth((s) => s.user)!;
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio ?? '');
  const [whoCanMessage, setWho] = useState(user.whoCanMessage);
  const [lastSeenVisibility, setLastSeen] = useState(user.lastSeenVisibility);
  const [lowDataMode, setLowData] = useState(user.lowDataMode);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = await api<{ user: MeUser }>('/v1/me', { method: 'PATCH', body: { displayName, bio, whoCanMessage, lastSeenVisibility, lowDataMode } });
      useAuth.getState().setUser(r.user);
      router.back();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={{ padding: space(5), gap: space(5) }}>
      <Input label="Display name" value={displayName} onChangeText={setDisplayName} maxLength={50} />
      <Input label="Bio" value={bio} onChangeText={setBio} maxLength={160} multiline />
      <View style={{ gap: space(2) }}>
        <Text variant="label">Who can message me</Text>
        <Choice value={whoCanMessage} onChange={setWho} options={[['EVERYONE', 'Everyone'], ['CONTACTS', 'My contacts']]} />
      </View>
      <View style={{ gap: space(2) }}>
        <Text variant="label">Who can see my last seen</Text>
        <Choice value={lastSeenVisibility} onChange={setLastSeen} options={[['EVERYONE', 'Everyone'], ['CONTACTS', 'Contacts'], ['NOBODY', 'Nobody']]} />
      </View>
      <Row>
        <View style={{ flex: 1 }}>
          <Text>Low-data mode</Text>
          <Text variant="small">Don't auto-download photos and voice notes.</Text>
        </View>
        <Switch value={lowDataMode} onValueChange={setLowData} accessibilityLabel="Low-data mode" />
      </Row>
      {error ? <Text style={{ color: t.danger }}>{error}</Text> : null}
      <Button title="Save" onPress={save} loading={saving} />
    </ScrollView>
  );
}
