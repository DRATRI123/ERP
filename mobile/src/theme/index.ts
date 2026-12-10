/**
 * Design tokens. A calm fintech look: neutral surfaces, one confident brand colour, clear
 * semantic colours for money in (green), money out / due (red) and warnings (amber).
 * Contrast of text on surface is ≥ 4.5:1 in both modes.
 */
import { useColorScheme } from 'react-native';
import { createContext, useContext } from 'react';

export const palette = {
  light: {
    background: '#F5F6F8',
    surface: '#FFFFFF',
    surfaceAlt: '#EEF0F4',
    border: '#E1E4EA',
    text: '#111827',
    textMuted: '#5B6475',
    textInverse: '#FFFFFF',
    primary: '#1F5EFF',
    primarySoft: '#E7EEFF',
    success: '#0F8A5F',
    successSoft: '#E3F5EE',
    danger: '#C8322B',
    dangerSoft: '#FCE9E8',
    warning: '#9A6200',
    warningSoft: '#FFF3DB',
    chartA: '#1F5EFF',
    chartB: '#F08C2B',
    overlay: 'rgba(17,24,39,0.45)',
  },
  dark: {
    background: '#0B0F17',
    surface: '#151B26',
    surfaceAlt: '#1D2533',
    border: '#2A3344',
    text: '#F3F5F9',
    textMuted: '#A3ACBD',
    textInverse: '#0B0F17',
    primary: '#6E97FF',
    primarySoft: '#1B2A4D',
    success: '#3FCB93',
    successSoft: '#123326',
    danger: '#FF7A72',
    dangerSoft: '#3A1A19',
    warning: '#F2B84B',
    warningSoft: '#3A2B0E',
    chartA: '#6E97FF',
    chartB: '#F5A65B',
    overlay: 'rgba(0,0,0,0.6)',
  },
};

export type Colors = typeof palette.light;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 } as const;
export const font = {
  caption: 12,
  small: 13,
  body: 15,
  bodyLarge: 17,
  title: 20,
  heading: 24,
  display: 32,
} as const;
/** Minimum touch target (Android guidance: 48 dp). */
export const touch = 48;

export interface Theme {
  dark: boolean;
  c: Colors;
}

export type ThemePreference = 'system' | 'light' | 'dark';

export const ThemePreferenceContext = createContext<{ pref: ThemePreference; setPref: (p: ThemePreference) => void }>({
  pref: 'system',
  setPref: () => {},
});

export function useTheme(): Theme {
  const system = useColorScheme();
  const { pref } = useContext(ThemePreferenceContext);
  const dark = pref === 'system' ? system === 'dark' : pref === 'dark';
  return { dark, c: dark ? palette.dark : palette.light };
}
