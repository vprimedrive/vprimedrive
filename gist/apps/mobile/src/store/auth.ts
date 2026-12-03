import { create } from 'zustand';
import { storage } from '../lib/storage';
import type { AuthTokens, MeUser } from '@gist/shared';

const KEY = 'gist.auth';

interface AuthState {
  ready: boolean;
  tokens: AuthTokens | null;
  user: MeUser | null;
  setSession: (tokens: AuthTokens, user?: MeUser) => Promise<void>;
  setTokens: (tokens: AuthTokens) => Promise<void>;
  setUser: (user: MeUser) => void;
  clear: () => Promise<void>;
  hydrate: () => Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  ready: false,
  tokens: null,
  user: null,
  setSession: async (tokens, user) => {
    set({ tokens, user: user ?? get().user });
    await storage.set(KEY, JSON.stringify({ tokens, user: user ?? get().user }));
  },
  setTokens: async (tokens) => {
    set({ tokens });
    await storage.set(KEY, JSON.stringify({ tokens, user: get().user }));
  },
  setUser: (user) => {
    set({ user });
    void storage.set(KEY, JSON.stringify({ tokens: get().tokens, user }));
  },
  clear: async () => {
    set({ tokens: null, user: null });
    await storage.del(KEY);
  },
  hydrate: async () => {
    try {
      const raw = await storage.get(KEY);
      if (raw) set(JSON.parse(raw));
    } finally {
      set({ ready: true });
    }
  },
}));
