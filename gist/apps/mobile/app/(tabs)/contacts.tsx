import { Screen, EmptyState, Text } from '@/components/ui';

export default function ContactsScreen() {
  return (
    <Screen>
      <Text variant="title">Contacts</Text>
      <EmptyState title="Nothing here yet" body="Add people by @username, QR or link. Coming in stage 2." />
    </Screen>
  );
}
