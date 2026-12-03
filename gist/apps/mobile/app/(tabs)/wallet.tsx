import { Screen, EmptyState, Text } from '@/components/ui';

export default function WalletScreen() {
  return (
    <Screen>
      <Text variant="title">Wallet</Text>
      <EmptyState title="Nothing here yet" body="Your balance, account number and transactions arrive in stage 3." />
    </Screen>
  );
}
