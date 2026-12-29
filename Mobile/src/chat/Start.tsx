/** What's where the messages would be: loading, why they didn't come, or a chat with nothing in it yet. */
import { type ReactNode, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { starterSuggestions } from '@/model/bots/botStarters'
import type { Contact } from '@/model/contact'
import { Button } from '../Controls'
import { BotAvatar } from '../kit/Avatar'
import { useTheme } from '../theme'

/** Loading for this long is the network's doing, so it says so. */
const slowMs = 10_000

export function Loading({ name, since }: { name: string; since: number | null }) {
  const [isSlow, setSlow] = useState(false)
  useEffect(() => {
    setSlow(false)
    if (since === null) return
    const timer = setTimeout(() => setSlow(true), Math.max(0, since + slowMs - Date.now()))
    return () => clearTimeout(timer)
  }, [since])
  return (
    <View style={styles.middle}>
      <ActivityIndicator accessibilityLabel={`Loading ${name}’s chat`} />
      {isSlow && <Quiet>{`${name}’s chat is still loading. The network is slow, so this can take a minute.`}</Quiet>}
    </View>
  )
}

export function LoadFailed({ words, retry }: { words: string; retry: () => void }) {
  return (
    <View style={styles.middle}>
      <Quiet>{words}</Quiet>
      <Button title="Try Again" onPress={retry} />
    </View>
  )
}

/** A line to everyone, not a message: earlier ones that don't load, a room that can't answer. */
export function Quiet({ children }: { children: ReactNode }) {
  const theme = useTheme()
  return <Text style={[styles.quiet, { color: theme.secondary }]}>{children}</Text>
}

/** Above the oldest message loaded, in a chat with older ones: they come as you get near. */
export function Earlier({ name, failed, retry }: { name: string; failed: boolean; retry: () => void }) {
  if (!failed) return <ActivityIndicator style={styles.earlier} accessibilityLabel={`Loading older messages with ${name}`} />
  return (
    <View style={styles.earlier}>
      <Quiet>Couldn’t load older messages.</Quiet>
      <Button title="Try Again" onPress={retry} />
    </View>
  )
}

/** A Bot's chat with nothing in it: who it is, and three things to try. They're fixed words: a model's welcome would cost a call. */
export function EmptyChat({ contact, send }: { contact: Contact; send: (words: string) => void }) {
  const theme = useTheme()
  const role = contact.details?.description?.trim()
  return (
    <View style={styles.empty}>
      <View style={styles.who}>
        <BotAvatar contact={contact} size={84} showsStatus={false} />
        <Text style={{ color: theme.ink, fontSize: 21, fontWeight: '600' }}>{contact.name}</Text>
        {role ? (
          <Text style={{ color: theme.secondary, fontSize: 15, lineHeight: 20, textAlign: 'center' }} numberOfLines={3}>
            {role}
          </Text>
        ) : null}
      </View>
      <View style={styles.tries}>
        <Text style={{ color: theme.secondary, fontSize: 14, fontWeight: '500', paddingLeft: 4 }}>Try one</Text>
        {starterSuggestions(contact.details?.description).map((words) => (
          <Pressable key={words} onPress={() => send(words)} accessibilityRole="button" accessibilityHint={`Sends it to ${contact.name}`} style={({ pressed }) => [styles.try, { backgroundColor: theme.pane, borderColor: theme.border, opacity: pressed ? 0.7 : 1 }]}>
            <Text style={{ color: theme.ink, fontSize: 16 }} numberOfLines={1}>
              {words}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  middle: { alignItems: 'center', gap: 14, paddingTop: 160, paddingHorizontal: 24 },
  earlier: { alignItems: 'center', gap: 6, paddingVertical: 14 },
  quiet: { fontSize: 14, lineHeight: 20, textAlign: 'center', paddingVertical: 6 },
  empty: { gap: 28, paddingTop: 40, paddingBottom: 12, paddingHorizontal: 4 },
  who: { alignItems: 'center', gap: 8 },
  tries: { alignItems: 'flex-start', gap: 8 },
  try: { minHeight: 44, maxWidth: '100%', justifyContent: 'center', borderWidth: 1, borderRadius: 22, paddingHorizontal: 16 }
})
