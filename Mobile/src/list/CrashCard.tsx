/** After a crash, once: over the chats, an offer to share the report iOS made. */
import { useEffect, useState } from 'react'
import { Share, StyleSheet, Text, View } from 'react-native'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { Button } from '../Controls'
import { type CrashReport, crashReports } from '../outside/crashReports'
import { useTheme } from '../theme'

/** A tap meant for the chat that was there a moment ago doesn't count. */
const settleMs = 500

export async function shareCrashReport(report: CrashReport) {
  const { action } = await Share.share({ url: crashReports.copy(report) })
  watch('crash.shared', { shared: action === Share.sharedAction })
}

export function CrashCard() {
  const report = useModel(crashReports).card
  return report && <Offer key={report.id} report={report} />
}

function Offer({ report }: { report: CrashReport }) {
  const theme = useTheme()
  const [takesTaps, setTakesTaps] = useState(false)
  useEffect(() => {
    crashReports.offer(report)
    watch('crash.offered')
    const timer = setTimeout(() => setTakesTaps(true), settleMs)
    return () => clearTimeout(timer)
  }, [report])
  // The card stays while the share sheet is up.
  const share = () => void shareCrashReport(report).finally(() => crashReports.putAway())
  return (
    <View style={[styles.card, { backgroundColor: theme.bubble }]}>
      <Text style={{ color: theme.ink, fontSize: 17, fontWeight: '600' }} accessibilityRole="header">
        Usual Bot quit unexpectedly
      </Text>
      <Text style={{ color: theme.secondary, fontSize: 15 }}>A report is ready on this iPhone. Nothing is sent unless you share it.</Text>
      <View style={styles.buttons}>
        <Button title="Not Now" fills disabled={!takesTaps} onPress={() => crashReports.putAway()} />
        <Button title="Share Report" prominent fills disabled={!takesTaps} onPress={share} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 16, borderRadius: 18, marginHorizontal: 12, marginVertical: 8 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 4 }
})
