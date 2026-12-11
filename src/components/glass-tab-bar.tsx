// A floating, frosted-glass tab bar: a rounded bar that hovers above the bottom of the screen,
// with the content behind it blurred as you scroll.
import { BlurView } from 'expo-blur';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, isDark } from '@/theme';

// Frosting, rim, highlight and active pill for each theme.
const GLASS = isDark
  ? { tint: 'systemUltraThinMaterialDark' as const, wash: 'rgba(23, 38, 49, 0.35)', edge: 'rgba(255, 255, 255, 0.12)', shine: 'rgba(255, 255, 255, 0.10)', pill: 'rgba(255, 255, 255, 0.14)', pillEdge: 'rgba(255, 255, 255, 0.18)', shadow: 'rgba(0, 0, 0, 0.45)' }
  : { tint: 'systemUltraThinMaterialLight' as const, wash: 'rgba(255, 255, 255, 0.14)', edge: 'rgba(255, 255, 255, 0.75)', shine: 'rgba(255, 255, 255, 0.9)', pill: 'rgba(255, 255, 255, 0.72)', pillEdge: 'rgba(255, 255, 255, 0.95)', shadow: 'rgba(23, 43, 58, 0.18)' };

/** Height of the bar itself. */
export const GLASS_TAB_BAR_HEIGHT = 68;
/** Gap between the bar and the bottom of the screen (on top of the home-indicator space). */
const FLOAT_GAP = 10;
// As a home-screen web app, iPhones don't always report the home indicator's space.
const MIN_BOTTOM_SPACE = 20;

export function GlassTabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, MIN_BOTTOM_SPACE) + FLOAT_GAP - 8;

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom }]}>
      <View style={styles.shadow}>
        <View style={styles.bar}>
          <BlurView
            intensity={Platform.OS === 'android' ? 40 : 30}
            tint={GLASS.tint}
            blurMethod="dimezisBlurViewSdk31Plus"
            style={StyleSheet.absoluteFill}
          />
          <View style={[StyleSheet.absoluteFill, styles.tintLayer]} />
          <View role="tablist" style={styles.row}>
            {state.routes.map((route, index) => {
              const { options } = descriptors[route.key];
              const focused = index === state.index;
              const color = focused ? colors.tealText : colors.navy;
              const label = options.title ?? route.name;
              const badge = options.tabBarBadge;

              const onPress = () => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) navigateToTab(route.key);
              };

              return (
                <Pressable
                  key={route.key}
                  role="tab"
                  accessibilityState={{ selected: focused }}
                  accessibilityLabel={typeof badge !== 'undefined' ? `${label}, ${badge} new` : label}
                  onPress={onPress}
                  onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
                  style={styles.item}>
                  <View style={[styles.pill, focused && styles.pillOn]}>
                    <View>
                      {options.tabBarIcon?.({ focused, color, size: 26 })}
                      {typeof badge !== 'undefined' ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>{badge}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text numberOfLines={1} style={[styles.label, { color }]}>
                      {label}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 14, right: 14, alignItems: 'center' },
  shadow: {
    width: '100%',
    maxWidth: 560,
    borderRadius: GLASS_TAB_BAR_HEIGHT / 2,
    boxShadow: `0 10px 30px ${GLASS.shadow}`,
  },
  bar: {
    height: GLASS_TAB_BAR_HEIGHT,
    borderRadius: GLASS_TAB_BAR_HEIGHT / 2,
    overflow: 'hidden',
    // The bright rim and inner highlight that make it read as glass.
    borderWidth: 1,
    borderColor: GLASS.edge,
    boxShadow: `inset 0 1px 1px ${GLASS.shine}, inset 0 -1px 2px rgba(23, 43, 58, 0.06)`,
  },
  // A faint wash: the content behind stays visible, just blurred.
  tintLayer: { backgroundColor: GLASS.wash },
  row: { flex: 1, flexDirection: 'row', alignItems: 'stretch', padding: 5 },
  item: { flex: 1 },
  pill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: (GLASS_TAB_BAR_HEIGHT - 10) / 2,
  },
  // The current tab sits on a raised, brighter piece of glass.
  pillOn: {
    backgroundColor: GLASS.pill,
    borderWidth: 1,
    borderColor: GLASS.pillEdge,
    boxShadow: '0 2px 8px rgba(23, 43, 58, 0.12)',
  },
  label: { fontFamily: fonts.label, fontSize: 12, lineHeight: 15 },
  badge: {
    position: 'absolute',
    top: -6,
    right: -14,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.apricot,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: fonts.label, fontSize: 11, lineHeight: 14, color: colors.onApricot },
});
