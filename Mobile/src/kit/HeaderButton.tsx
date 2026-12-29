/** What floats over a chat beside Back: round buttons, and the glass they and the name's pill are made of. */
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

export const headerButton = { size: 44, gap: 8 }

const styles = StyleSheet.create({
  button: { width: headerButton.size, height: headerButton.size, alignItems: 'center', justifyContent: 'center' },
  glass: { ...StyleSheet.absoluteFill, borderRadius: headerButton.size / 2 },
  faint: { opacity: 0.5 }
})
