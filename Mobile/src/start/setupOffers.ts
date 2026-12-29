/** "Add hermes.example.com?" for a setup code or link, wherever the app is. Nothing connects until you say yes. */
import { Alert } from 'react-native'
import { setupLines, setupTitle } from '@/features/connect/SetupConfirmation'
import type { AppModel } from '@/model/AppModel'
import { type GatewaySetup, gatewaySetups, setupChoice, setupHost } from '@/model/setup/gatewaySetup'
import { watch } from '@/model/watch/watch'

export function askAboutSetups(app: AppModel) {
  const setups = gatewaySetups(app)
  let asked: GatewaySetup | string | null = null
  setups.subscribe(() => {
    const { offer, problem } = setups
    if (asked === (offer ?? problem)) return
    asked = offer ?? problem
    const dismiss = () => setups.dismiss()
    if (offer) {
      const choice = setupChoice(app, offer)
      watch('setup.asked', { choice: choice.kind })
      const yes = choice.kind === 'add' ? 'Add' : choice.kind === 'switchTo' ? 'Switch' : null
      const buttons = yes ? [{ text: 'Cancel', style: 'cancel' as const, onPress: dismiss }, { text: yes, onPress: () => setups.accept() }] : [{ text: 'OK', onPress: dismiss }]
      Alert.alert(setupTitle(choice, setupHost(offer)), setupLines(choice, offer).join('\n\n'), buttons)
    } else if (problem !== null) Alert.alert('Can’t Use This Code', problem, [{ text: 'OK', onPress: dismiss }])
  })
}
