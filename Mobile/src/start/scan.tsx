/** Scan Code: reads the setup code another device shows, then asks before adding its gateway (`setupOffers.ts`). */
import { getCameraPermissionsAsync } from 'expo-image-picker'
import { useEffect, useState } from 'react'
import { Linking, StyleSheet, Text, View } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import { useApp } from '@/model/react'
import { gatewaySetups, readSetupCode, SetupProblem, setupWords } from '@/model/setup/gatewaySetup'
import { watch } from '@/model/watch/watch'
import { native } from '../../modules/phone-parts'
import { Button } from '../Controls'
import { confirm, sayProblem } from '../kit/dialogs'
import { useTheme } from '../theme'

/** Not in the Simulator, nor on some iPads. */
export function useCanScan(): boolean {
  const [can, setCan] = useState(false)
  useEffect(() => {
    native?.canScanCodes().then(setCan, () => undefined)
  }, [])
  return can
}

export async function scanSetup(app: AppModel) {
  if (!native) return
  let found: string | null = null
  const listener = native.addListener('onCode', ({ text }) => {
    try {
      readSetupCode(text)
      found = text
      void native!.closeScanner()
    } catch (error) {
      // Another kind of code, say a menu's: it keeps looking.
      void native!.scannerSays(error instanceof SetupProblem ? error.message : setupWords.notSetupCode)
    }
  })
  try {
    await native.scanCode('Point at the code in Usual Bot › Add iPhone on your Mac.')
    watch('setup.scanned', { found: found !== null })
  } catch {
    const { granted } = await getCameraPermissionsAsync()
    watch('problem.scan', { allowed: granted })
    if (granted) sayProblem('The Camera Isn’t Available', 'Usual Bot can’t use the camera right now. Type the address instead.')
    else if (await confirm({ title: 'Usual Bot Can’t Use the Camera', message: 'Allow the camera in Settings to scan a code, or type the address instead.', action: 'Open Settings' })) void Linking.openSettings()
  } finally {
    listener.remove()
  }
  if (found !== null) gatewaySetups(app).offerScanned(found)
}

export function ScanButton({ prominent = false }: { prominent?: boolean }) {
  const app = useApp()
  const theme = useTheme()
  if (!useCanScan()) return null
  return (
    <View style={styles.scan}>
      <Button title="Scan Code" prominent={prominent} onPress={() => void scanSetup(app)} hint="Reads a Hermes setup code with the camera" />
      {prominent && <Text style={[styles.where, { color: theme.secondary }]}>On your Mac: Usual Bot › Add iPhone</Text>}
    </View>
  )
}

const styles = StyleSheet.create({
  scan: { gap: 8 },
  where: { fontSize: 13, lineHeight: 18, textAlign: 'center' }
})
