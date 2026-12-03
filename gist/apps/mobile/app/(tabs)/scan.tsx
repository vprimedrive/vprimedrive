import { Screen, EmptyState, Text } from '@/components/ui';

export default function ScanScreen() {
  return (
    <Screen>
      <Text variant="title">Scan</Text>
      <EmptyState title="Nothing here yet" body="Scan a Gist QR to chat or pay. Coming in stage 5." />
    </Screen>
  );
}
