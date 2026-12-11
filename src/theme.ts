// Neebo brand tokens, from the Brand Identity Guidelines v1.0.
// Cream canvas, Navy for structure and text, Teal for the one primary action,
// Sage for grouped content, Apricot sparingly for rewards and celebration.

import { Appearance } from 'react-native';

import { readThemePref } from '@/lib/theme-pref';

/** The fixed brand palette. Share cards and the logo always use it, whatever the theme. */
export const brand = {
  navy: '#172B3A',
  teal: '#168C7A',
  sage: '#DCE9DF',
  apricot: '#F2A66F',
  apricotTint: '#FBE3D1',
  cream: '#F7F4EC',
  white: '#FFFFFF',
} as const;

const light = {
  navy: '#172B3A', // ink for icons and strong labels
  teal: '#168C7A',
  sage: '#DCE9DF', // grouped content
  apricot: '#F2A66F',
  apricotTint: '#FBE3D1',
  cream: '#F7F4EC',
  white: '#FFFFFF', // raised surfaces: cards, inputs, chips

  // Semantic UI tokens derived from the palette (no new brand colours).
  text: '#172B3A',
  textMuted: '#4A5B68', // navy at reduced strength; passes AA on cream and white
  border: '#E3DED2',
  surface: '#FFFFFF',
  background: '#F7F4EC',
  // Filled controls with white text. Brand teal gives 4.1:1 with white, under the 4.5:1
  // AA minimum for 16 px labels, so filled surfaces use a slightly deeper teal (4.7:1).
  primary: '#14826F',
  primaryPressed: '#0F6B5D',
  // Teal text on cream is under 4.5:1 at small sizes, so links and small labels use this darker teal.
  tealText: '#0F6B5D',
  danger: '#A23B2A',
  /** Text and icons on filled teal (primary) surfaces. */
  onPrimary: '#FFFFFF',
  onPrimaryMuted: 'rgba(255, 255, 255, 0.8)',
  /** Text on apricot badges. */
  onApricot: '#172B3A',
};

// Dark: deep navy canvas, light ink, muted sage and apricot tints. Same token names, so screens
// need no changes; "navy" and "white" become the ink and surface roles they play.
const dark: typeof light = {
  navy: '#E6ECF0',
  teal: '#2FA892',
  sage: '#1E3832',
  apricot: '#F2A66F',
  apricotTint: '#45311F',
  cream: '#0E1A23',
  white: '#172631',

  text: '#E6ECF0',
  textMuted: '#A3B1BC',
  border: '#2A3B48',
  surface: '#172631',
  background: '#0E1A23',
  primary: '#14826F',
  primaryPressed: '#0F6B5D',
  tealText: '#5CCBB6',
  danger: '#F08C78',
  onPrimary: '#FFFFFF',
  onPrimaryMuted: 'rgba(255, 255, 255, 0.8)',
  onApricot: '#172B3A',
};

const pref = readThemePref();
/** Picked once as the app starts; changing the setting reloads the app. */
export const isDark = pref === 'dark' || (pref === 'system' && Appearance.getColorScheme() === 'dark');

export const colors = isDark ? dark : light;

export const fonts = {
  display: 'Manrope_800ExtraBold',
  title: 'Manrope_700Bold',
  heading: 'Manrope_600SemiBold',
  body: 'DMSans_400Regular',
  label: 'DMSans_500Medium',
  button: 'DMSans_600SemiBold',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Side margin of every screen, and the gap between its sections. */
export const layout = {
  gutter: 20,
  section: 20,
  /** Room at the end of a scrolling screen so the last item clears the floating tab bar. */
  tabBarSpace: 128,
} as const;

// Consistent rounded cards and controls; avoid excessive pill shapes.
export const radius = { sm: 8, md: 12, lg: 16 } as const;

export const type = {
  display: { fontFamily: fonts.display, fontSize: 40, lineHeight: 46, color: colors.text },
  title: { fontFamily: fonts.title, fontSize: 28, lineHeight: 34, color: colors.text },
  heading: { fontFamily: fonts.heading, fontSize: 20, lineHeight: 26, color: colors.text },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23, color: colors.text },
  label: { fontFamily: fonts.label, fontSize: 13, lineHeight: 18, color: colors.textMuted },
  button: { fontFamily: fonts.button, fontSize: 16, lineHeight: 20 },
} as const;
