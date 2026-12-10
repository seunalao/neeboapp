import { StyleSheet, View } from 'react-native';

import { Tag } from '@/components/ui';
import { BADGES } from '@/lib/badges';
import { space } from '@/theme';

/** A row of trust badges. Renders nothing when there are none. */
export function TrustBadges({ badges, max = 3 }: { badges: string[] | undefined; max?: number }) {
  const known = (badges ?? []).filter((b) => BADGES[b]).slice(0, max);
  if (!known.length) return null;
  return (
    <View style={styles.row}>
      {known.map((b) => (
        <Tag key={b} icon={BADGES[b].icon} label={BADGES[b].label} tone={b === 'id_checked' ? 'navy' : 'sage'} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
});
