import './src/phone/globals'
import './src/phone/network'
import './src/phone/speech'
import { startRecorder } from './src/watch/recorder'
import { registerRootComponent } from 'expo'
import * as Updates from 'expo-updates'
import App from './App'
import { hearAnswers } from './src/answers'
import { tailscale } from './src/phone/tailnet'
import { noteStarted } from './src/updateOutcome'
import { countUsage } from './src/usage'
import { hearWork } from './src/work'

startRecorder()
if (Updates.isEnabled && !__DEV__) {
  noteStarted()
  countUsage()
}
tailscale.listen()
// Not in `App`: an answer typed on a notification starts this with no screen.
hearAnswers()
hearWork()
registerRootComponent(App)
