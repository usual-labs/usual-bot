import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native'
import { useTheme } from './theme'

export function Button({ title, onPress, prominent = false, disabled = false, fills = false, hint }: { title: string; onPress: () => void; prominent?: boolean; disabled?: boolean; fills?: boolean; hint?: string }) {
  const theme = useTheme()
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityHint={hint}
      style={({ pressed }) => [styles.button, fills && styles.fills, { backgroundColor: prominent ? theme.ink : theme.pane, borderColor: prominent ? theme.ink : theme.border, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}
    >
      <Text style={[styles.title, { color: prominent ? theme.pane : theme.ink }]}>{title}</Text>
    </Pressable>
  )
}

/** A button's look, for what opens a menu: iOS's menu takes the tap itself. */
export function ButtonFace({ title }: { title: string }) {
  const theme = useTheme()
  return (
    <View style={[styles.button, { backgroundColor: theme.pane, borderColor: theme.border }]}>
      <Text style={[styles.title, { color: theme.ink }]}>{title}</Text>
    </View>
  )
}

export function Field(props: TextInputProps & { label: string }) {
  const theme = useTheme()
  const { label, ...input } = props
  return (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={theme.secondary}
      autoCapitalize="none"
      autoCorrect={false}
      {...input}
      style={[styles.field, { color: theme.ink, backgroundColor: theme.pane, borderColor: theme.border }]}
    />
  )
}

/** Something the chat waits on you for, or a failure you can do something about. */
export function Card({ title, children }: { title: string; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={[styles.card, { backgroundColor: theme.floating, borderColor: theme.border }]}>
      <Text style={[styles.heading, { color: theme.ink }]} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  button: { minHeight: 44, borderRadius: 14, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  fills: { flex: 1 },
  title: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  field: { minHeight: 48, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 11, fontSize: 17 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 12, marginTop: 12 },
  heading: { fontSize: 17, fontWeight: '600' }
})
