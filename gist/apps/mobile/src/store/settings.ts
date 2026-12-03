import { create } from 'zustand';
import { storage } from '../lib/storage';

type ThemePref = 'system' | 'light' | 'dark';
interface SettingsState {
  theme: ThemePref;
  hideBalance: boolean;
  setTheme: (t: ThemePref) => void;
  setHideBalance: (h: boolean) => void;
  hydrate: () => Promise<void>;
}

const KEY = 'gist.settings';
export const useSettings = create<SettingsState>((set, get) => ({
  theme: 'system',
  hideBalance: false,
  setTheme: (theme) => { set({ theme }); void persist(get()); },
  setHideBalance: (hideBalance) => { set({ hideBalance }); void persist(get()); },
  hydrate: async () => {
    const raw = await storage.get(KEY);
    if (raw) set(JSON.parse(raw));
  },
}));
const persist = (s: SettingsState) => storage.set(KEY, JSON.stringify({ theme: s.theme, hideBalance: s.hideBalance }));
