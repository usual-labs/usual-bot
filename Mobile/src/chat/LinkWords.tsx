import { Image } from 'expo-image'
import { type StyleProp, StyleSheet, Text, type TextStyle } from 'react-native'
import { holdLink, type LinkLook, openLink, useLinkIcons } from './linkLook'

/** A link's icon, and that with the room after it, as parts of its letters' size. */
const iconSide = 13 / 15
export const iconRoom = iconSide + 2 / 15

/** A link among words the phone draws itself: a table cell's, or your own message's (`tint`: in its bubble's ink). */
export function LinkWords({ href, words, look, size, tint, style }: { href: string; words: string; look: LinkLook | null; size: number; tint?: string; style?: StyleProp<TextStyle> }) {
  const icons = useLinkIcons()
  const uri = look && icons.file(look.symbol, look.isBold)
  const side = size * iconSide
  return (
    <Text onPress={() => openLink(href)} onLongPress={() => holdLink(href)} accessibilityRole="link" accessibilityLabel={[look?.spoken, words].filter(Boolean).join(' ')} style={style}>
      {uri && <Image source={{ uri }} tintColor={tint ?? look.color} contentFit="contain" style={{ width: side, height: side, marginRight: size * (iconRoom - iconSide), transform: [{ translateY: size * 0.12 }] }} />}
      <Text style={styles.words}>{look?.label ?? words}</Text>
    </Text>
  )
}

const styles = StyleSheet.create({ words: { textDecorationLine: 'underline' } })
