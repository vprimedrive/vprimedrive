import { useColorScheme } from 'react-native';
import { useSettings } from './store/settings';

const palette = {
  green: '#0A8F5B', // primary: trust, money
  greenDark: '#3FD39A',
  red: '#D93636',
  amber: '#C77A00',
};

export const light = {
  mode: 'light' as 'light' | 'dark',
  bg: '#FFFFFF',
  surface: '#F4F6F5',
  card: '#FFFFFF',
  text: '#0F1A15',
  textMuted: '#5B6B63',
  border: '#E1E7E4',
  primary: palette.green,
  onPrimary: '#FFFFFF',
  success: '#0A7D4F',
  danger: palette.red,
  warning: palette.amber,
  pending: '#8A6100',
  bubbleMine: '#DCF5E8',
  bubbleTheirs: '#F1F3F2',
};

export const dark: typeof light = {
  mode: 'dark',
  bg: '#0B1210',
  surface: '#141E1A',
  card: '#18241F',
  text: '#EAF2EE',
  textMuted: '#9DB0A7',
  border: '#24332D',
  primary: palette.greenDark,
  onPrimary: '#05140D',
  success: '#45D49C',
  danger: '#FF6B6B',
  warning: '#F5B544',
  pending: '#F5C76A',
  bubbleMine: '#123D2B',
  bubbleTheirs: '#1C2924',
};

export type Theme = typeof light;

export function useTheme(): Theme {
  const system = useColorScheme();
  const pref = useSettings((s) => s.theme);
  const scheme = pref === 'system' ? system : pref;
  return scheme === 'dark' ? dark : light;
}

/** Minimum tap target (accessibility). */
export const TAP = 48;
export const radius = { sm: 8, md: 12, lg: 20, pill: 999 };
export const space = (n: number) => n * 4;
