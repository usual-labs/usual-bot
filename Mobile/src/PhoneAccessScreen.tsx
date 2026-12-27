import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { profileOf } from '@/model/contact'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { phoneAccess, switches } from './phone/access'
import { useTheme } from './theme'

/** What each Bot may use on this iPhone. */
export function PhoneAccessScreen() {
  const gateway = useActiveGateway()
  const theme = useTheme()
  const { choices, problem, saving } = useModel(phoneAccess)
  const bots = (gateway?.orderedContacts ?? []).filter((contact) => contact.kind === 'agent')
  const [chosen, setChosen] = useState<string | null>(null)
  const bot = bots.find((item) => item.id === chosen) ?? bots[0]
  const profile = bot ? profileOf(bot) : null
  const small = { color: theme.secondary, ...styles.small }
  return (
    <ScrollView style={{ backgroundColor: theme.pane }} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      <Text style={small}>What you turn on here, that Bot can use through this iPhone, even with the trial closed when Siri starts it. The switches are the trial’s own: your real Usual Bot keeps its own.</Text>
      <View>
        {bots.map((item) => (
          <Pressable key={item.id} onPress={() => setChosen(item.id)} accessibilityRole="radio" accessibilityState={{ checked: item.id === bot?.id }} style={styles.row}>
            <Text style={{ color: theme.ink, fontSize: 16, fontWeight: item.id === bot?.id ? '700' : '400' }}>{item.name}</Text>
            {item.id === bot?.id && <Text style={{ color: theme.accent, fontSize: 18, fontWeight: '700' }}>✓</Text>}
          </Pressable>
        ))}
      </View>
      {bot && profile !== null && (
        <View>
          <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '700' }} accessibilityRole="header">
            {bot.name} can
          </Text>
          {switches.map(({ key, title }) => (
            <View key={key} style={styles.row}>
              <Text style={{ flex: 1, color: theme.ink, fontSize: 16 }}>{title}</Text>
              <Switch value={choices[profile]?.[key] === true} disabled={saving.has(profile)} onValueChange={(isOn) => void phoneAccess.set(profile, key, isOn)} accessibilityLabel={title} />
            </View>
          ))}
        </View>
      )}
      {problem !== null && (
        <Text style={[styles.small, { color: theme.danger }]} accessibilityRole="alert">
          {problem}
        </Text>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  small: { fontSize: 14, lineHeight: 19 },
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }
})
