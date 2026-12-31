/** What floats over a chat beside Back: round buttons, and the glass they and the name's pill are made of; and a page's ⋯. */
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import { Pressable, StyleSheet, View } from 'react-native'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

/** A round button over a chat, as big as the name's pill is tall. */
export function HeaderButton({ symbol, label, disabled = false, tone, onPress }: { symbol: string; label: string; disabled?: boolean; tone?: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} style={styles.button}>
      {({ pressed: isPressed }) => (
        <>
          <PillGlass />
          <View style={(isPressed || disabled) && styles.faint}>
            <Symbol name={symbol} size={20} color={tone ?? theme.ink} />
          </View>
        </>
      )}
    </Pressable>
  )
}

/** What a pill over a chat is made of. Behind its words, not around them: glass recolours what it holds. */
export function PillGlass() {
  const theme = useTheme()
  return <GlassView style={[styles.glass, !isLiquidGlassAvailable() && { backgroundColor: theme.floating, borderColor: theme.border, borderWidth: 1 }]} pointerEvents="none" />
}

/** The ⋯ at a page's top. */
export function MoreMark() {
  return (
    <View style={styles.more}>
      <Symbol name="ellipsis" size={20} color={useTheme().ink} />
    </View>
  )
}

export const headerButton = { size: 44, gap: 8 }

const styles = StyleSheet.create({
  button: { width: headerButton.size, height: headerButton.size, alignItems: 'center', justifyContent: 'center' },
  glass: { ...StyleSheet.absoluteFill, borderRadius: headerButton.size / 2 },
  faint: { opacity: 0.5 },
  more: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' }
})
