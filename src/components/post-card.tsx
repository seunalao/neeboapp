import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Card, T, Tag } from '@/components/ui';
import { describeDistance, timeAgo } from '@/lib/location';
import { categoryLabel } from '@/lib/options';
import type { FeedPost } from '@/lib/types';
import { colors, radius, space } from '@/theme';

export function PostCard({ post }: { post: FeedPost }) {
  const where = post.audience === 'block' ? post.block_name : describeDistance(post.distance_km, post.area_name);
  return (
    <Card onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}>
      <View style={styles.tags}>
        <Tag
          icon={post.kind === 'ask' ? 'hand-left-outline' : 'gift-outline'}
          label={post.kind === 'ask' ? 'Ask' : 'Give · free'}
          tone={post.kind === 'ask' ? 'sage' : 'apricot'}
        />
        <Tag label={categoryLabel(post.kind, post.category)} />
        {post.audience === 'private' ? <Tag icon="lock-closed-outline" label="Just for you" tone="navy" /> : null}
        {post.status === 'matched' ? <Tag icon="checkmark-circle-outline" label="Matched" tone="navy" /> : null}
      </View>
      <View style={styles.main}>
        <View style={{ flex: 1, gap: space.xs }}>
          <T variant="heading" numberOfLines={2}>
            {post.title}
          </T>
          {post.body ? (
            <T style={{ color: colors.textMuted }} numberOfLines={2}>
              {post.body}
            </T>
          ) : null}
        </View>
        {post.photo_url ? <Image source={post.photo_url} style={styles.photo} contentFit="cover" /> : null}
      </View>
      <T variant="label">
        {[post.author_name ?? 'A neebo', where, timeAgo(post.created_at)].filter(Boolean).join(' · ')}
        {post.response_count > 0 ? ` · ${post.response_count} ${post.response_count === 1 ? 'reply' : 'replies'}` : ''}
      </T>
    </Card>
  );
}

const styles = StyleSheet.create({
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  main: { flexDirection: 'row', gap: space.md },
  photo: { width: 72, height: 72, borderRadius: radius.md, backgroundColor: colors.sage },
});
