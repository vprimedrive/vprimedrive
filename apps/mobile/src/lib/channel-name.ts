let seq = 0;
/**
 * Supabase returns the SAME channel object for the same topic name. If two
 * mounted components subscribe to e.g. `trip:<id>`, the second one adds
 * listeners to an already-subscribed channel and throws. Every subscriber
 * therefore gets a unique topic.
 */
export const channelName = (base: string) => `${base}:${++seq}:${Math.random().toString(36).slice(2, 8)}`;
