import { createContext, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { useLabs } from '@/model/settings/labs'
import { useTheme } from '../theme'

/** A Bot's messages stop short of the right edge, so they read as its side even when long. */
export const sideRoom = 44
/** In a room, beside its writer's picture. */
export const IsMember = createContext(false)

/** What a Bot's messages leave free at the right: nothing when they're plain words. */
export const useSideRoom = () => (useLabs().replyBubbles ? sideRoom : 0)

/** The rounded shape a Bot's words are in. Ones in a row share a corner where they meet. With bubbles off in Labs, the words alone, as far apart. */
export function Bubble({ joinsAbove = false, joinsBelow = false, children }: { joinsAbove?: boolean; joinsBelow?: boolean; children: ReactNode }) {
  const theme = useTheme()
  const { replyBubbles } = useLabs()
  if (!replyBubbles) return <View style={styles.plain}>{children}</View>
  return <View testID="reply-bubble" style={[styles.bubble, { backgroundColor: theme.bubble, borderTopLeftRadius: joinsAbove ? 6 : 18, borderBottomLeftRadius: joinsBelow ? 6 : 18 }]}>{children}</View>
}

const styles = StyleSheet.create({
  bubble: { maxWidth: '100%', borderTopRightRadius: 18, borderBottomRightRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  plain: { maxWidth: '100%', paddingVertical: 6 }
})
