/** VPrime brand design tokens, shared by the mobile app and the admin dashboard. */
export const colors = {
  primary: "#06CF9C",
  primaryPressed: "#05B488",
  primaryDeep: "#047A5D", // accessible green for text on white
  white: "#FFFFFF",
  dark: "#111614",
  ink2: "#3B4541",
  muted: "#6B7671",
  line: "#E3E8E6",
  background: "#F5F7F6",
  mint: "#EAF9F3",
  danger: "#E5484D",
  dangerBg: "#FDECEC",
  warning: "#E8A317",
  warningBg: "#FDF5E3",
  info: "#3E7BFA",
  infoBg: "#EAF1FF",
} as const;

export const radii = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 } as const;
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const fontSizes = { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, xxl: 28, display: 40 } as const;
