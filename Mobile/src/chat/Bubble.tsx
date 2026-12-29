import { createContext, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '../theme'

/** A Bot's messages stop short of the right edge, so they read as its side even when long. */
export const sideRoom = 44
/** In a room, beside its writer's picture. */
export const IsMember = createContext(false)

/** The rounded shape a Bot's words are in. Ones in a row share a corner where they meet. */
export function Bubble({ joinsAbove = false, joinsBelow = false, children }: { joinsAbove?: boolean; joinsBelow?: boolean; children: ReactNode }) {
  const theme = useTheme()
  return <View style={[styles.bubble, { backgroundColor: theme.bubble, borderTopLeftRadius: joinsAbove ? 6 : 18, borderBottomLeftRadius: joinsBelow ? 6 : 18 }]}>{children}</View>
}

const styles = StyleSheet.create({ bubble: { maxWidth: '100%', borderTopRightRadius: 18, borderBottomRightRadius: 18, paddingHorizontal: 14, paddingVertical: 9 } })
