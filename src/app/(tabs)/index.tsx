import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PostCard } from '@/components/post-card';
import { Button, Chip, Empty, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import type { PostKind } from '@/lib/types';
import { useFeed } from '@/lib/use-feed';
import { colors, space } from '@/theme';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function Home() {
  const { profile } = useAuth();
  const [kind, setKind] = useState<PostKind | null>(null);
  const { posts, loading, error, reload } = useFeed({ kind });

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.background }}>
      <FlatList
        data={posts}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => <PostCard post={item} />}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={colors.teal} />}
        ListHeaderComponent={
          <View style={{ gap: space.lg }}>
            <View style={{ gap: space.xs }}>
              <T variant="label">{profile?.area_name ?? 'Your area'}</T>
              <T variant="title">
                {greeting()}, {profile?.display_name ?? 'neebo'}!
              </T>
            </View>

            <View style={styles.actions}>
              <Button
                title="Ask"
                icon="hand-left-outline"
                style={{ flex: 1 }}
                onPress={() => router.push({ pathname: '/compose', params: { kind: 'ask' } })}
              />
              <Button
                title="Give"
                icon="gift-outline"
                variant="secondary"
                style={{ flex: 1 }}
                onPress={() => router.push({ pathname: '/compose', params: { kind: 'give' } })}
              />
            </View>

            <View style={styles.filters}>
              <Chip label="Everything" selected={kind === null} onPress={() => setKind(null)} />
              <Chip label="Asks" selected={kind === 'ask'} onPress={() => setKind('ask')} />
              <Chip label="Free stuff" selected={kind === 'give'} onPress={() => setKind('give')} />
            </View>
            {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
          </View>
        }
        ListEmptyComponent={
          loading ? undefined : (
            <Empty
              icon="leaf-outline"
              title="It's quiet around here"
              body="Be the first. Ask for something you need, or pass on something you no longer use."
            />
          )
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  list: { padding: space.lg, gap: space.md, width: '100%', maxWidth: 640, alignSelf: 'center' },
  actions: { flexDirection: 'row', gap: space.md },
  filters: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
});
