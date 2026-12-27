/**
 * Port of UsualUI/Thread/XPostCard.swift: under a reply, a card for each post on X it links to, with
 * its author, words, first picture and counts. Until X answers it's the post's address; where X won't
 * say there's no card, only the link in the words. Settings › General turns them off.
 */
import { xPictureAddress } from '@shared/xPosts'
import { Image } from 'expo-image'
import { useContext, useEffect, useState } from 'react'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { xPostsIn } from '@/features/thread/replyLinks'
import { demoXPost, type XPost, xPostByline, type XPostMedia, xPostSpoken, XPostStore } from '@/model/chat/xPost'
import { Files } from '../files/source'
import { api } from '../phone/api'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

const posts = new XPostStore(api.xPost)

export function XPosts({ text }: { text: string }) {
  const { showsXPosts } = useChatPreferences()
  const found = showsXPosts ? xPostsIn(text) : []
  return found.map((post) => <Card key={post.id} {...post} />)
}

function Card({ url, id }: { url: string; id: string }) {
  const theme = useTheme()
  const source = useContext(Files)
  const isDemo = source?.isDemo ?? false
  const isOnline = source?.isOnline ?? true
  const [now] = useState(Date.now)
  const [{ post, failed }, setAnswer] = useState<{ post: XPost | null; failed: boolean }>(() => ({ post: isDemo ? demoXPost(id, now) : posts.kept(id), failed: false }))
  useEffect(() => {
    if (post || isDemo) return
    let left = false
    // Offline it keeps waiting, and asks again once there's a connection.
    void posts.post(id).then((found) => left || setAnswer({ post: found, failed: found === null && isOnline }))
    return () => {
      left = true
    }
  }, [id, isDemo, isOnline, post])
  if (!post && (failed || isDemo)) return null
  return (
    <Pressable
      onPress={() => void Linking.openURL(url)}
      accessibilityRole="link"
      accessibilityLabel={post ? xPostSpoken(post, now) : 'Post on X'}
      accessibilityHint="Opens the post on X"
      style={({ pressed }) => [styles.card, { backgroundColor: theme.codeFill, borderColor: theme.border, opacity: pressed ? 0.7 : 1 }]}
    >
      {post ? <Post post={post} now={now} /> : <Waiting url={url} />}
    </Pressable>
  )
}

function Post({ post, now }: { post: XPost; now: number }) {
  const theme = useTheme()
  return (
    <>
      <View style={styles.top}>
        <Face post={post} />
        <View style={styles.names}>
          <View style={styles.name}>
            <Text numberOfLines={1} style={[styles.author, { color: theme.ink }]}>
              {post.author.name}
            </Text>
            {post.author.isVerified && <Symbol name="checkmark.seal.fill" size={14} color="#1d9bf0" />}
          </View>
          <Text numberOfLines={1} style={{ color: theme.secondary, fontSize: 13 }}>
            {xPostByline(post, now)}
          </Text>
        </View>
        <Mark />
      </View>
      {post.text !== '' && (
        <Text numberOfLines={12} style={{ color: theme.ink, fontSize: 15.5, lineHeight: 21 }}>
          {post.text}
        </Text>
      )}
      {post.media[0] && <Picture media={post.media[0]} more={post.media.length - 1} />}
      {(post.replies !== null || post.likes !== null) && (
        <View style={styles.counts}>
          {post.replies !== null && <Count value={post.replies} symbol="bubble.right" />}
          {post.likes !== null && <Count value={post.likes} symbol="heart" />}
        </View>
      )}
    </>
  )
}

const compact = new Intl.NumberFormat(undefined, { notation: 'compact' })

function Count({ value, symbol }: { value: number; symbol: string }) {
  const theme = useTheme()
  return (
    <View style={styles.name}>
      <Symbol name={symbol} size={13} color={theme.secondary} />
      <Text style={{ color: theme.secondary, fontSize: 13, fontVariant: ['tabular-nums'] }}>{compact.format(value)}</Text>
    </View>
  )
}

/** X's letter, as text: the app carries no X artwork. */
function Mark() {
  const theme = useTheme()
  return <Text style={{ color: theme.secondary, fontSize: 16, fontWeight: '600' }}>𝕏</Text>
}

/** Over their initial while it loads, or where there's none. */
function Face({ post }: { post: XPost }) {
  const theme = useTheme()
  const picture = xPictureAddress(post.author.picture ?? undefined)
  return (
    <View style={[styles.face, { backgroundColor: theme.selection }]}>
      <Text style={{ color: theme.secondary, fontSize: 16, fontWeight: '600' }}>{(Array.from(post.author.name)[0] ?? '').toUpperCase()}</Text>
      {picture && <Image source={picture} style={StyleSheet.absoluteFill} contentFit="cover" />}
    </View>
  )
}

/** The first picture, or a video's still with a play mark, in its own shape within limits. */
function Picture({ media, more }: { media: XPostMedia; more: number }) {
  const theme = useTheme()
  const [hasFailed, setHasFailed] = useState(false)
  const picture = xPictureAddress(media.url)
  if (!picture || hasFailed) return null
  const ratio = media.width > 0 && media.height > 0 ? media.width / media.height : 16 / 9
  return (
    <View style={[styles.picture, { aspectRatio: Math.min(Math.max(ratio, 0.8), 2), borderColor: theme.border, backgroundColor: theme.selection }]}>
      <Image source={picture} style={StyleSheet.absoluteFill} contentFit="cover" onError={() => setHasFailed(true)} />
      {media.isVideo && (
        <View style={styles.play}>
          <Symbol name="play.fill" size={18} color="#ffffff" />
        </View>
      )}
      {more > 0 && <Text style={styles.more}>+{more}</Text>}
    </View>
  )
}

/** The post's address until X answers. */
function Waiting({ url }: { url: string }) {
  const theme = useTheme()
  return (
    <View style={styles.top}>
      <Mark />
      <View style={styles.names}>
        <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '500' }}>Post on X</Text>
        <Text numberOfLines={1} style={{ color: theme.secondary, fontSize: 12.5 }}>
          {url}
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { alignSelf: 'stretch', maxWidth: 420, gap: 10, padding: 12, borderWidth: 1, borderRadius: 16, borderCurve: 'continuous' },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  names: { flex: 1, gap: 1 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  author: { flexShrink: 1, fontSize: 15, fontWeight: '600' },
  face: { width: 40, height: 40, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  picture: { width: '100%', borderRadius: 12, borderWidth: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  play: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  more: { position: 'absolute', right: 8, bottom: 8, borderRadius: 10, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3, backgroundColor: 'rgba(0, 0, 0, 0.55)', color: '#ffffff', fontSize: 12, fontWeight: '600' },
  counts: { flexDirection: 'row', gap: 18 }
})
