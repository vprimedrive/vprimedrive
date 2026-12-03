import { Redis } from 'ioredis';

/** Optional Redis. Returns null when REDIS_URL is not set; callers fall back to in-memory behaviour. */
export function createRedis(url?: string): Redis | null {
  if (!url) return null;
  const r = new Redis(url, { maxRetriesPerRequest: 2, lazyConnect: false, enableOfflineQueue: true });
  r.on('error', () => {});
  return r;
}
