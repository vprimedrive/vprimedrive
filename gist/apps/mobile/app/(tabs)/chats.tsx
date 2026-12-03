import { Screen, EmptyState, Text } from '@/components/ui';

export default function ChatsScreen() {
  return (
    <Screen>
      <Text variant="title">Chats</Text>
      <EmptyState title="Nothing here yet" body="Your chats will show up here. Find a friend by @username to start." />
    </Screen>
  );
}
