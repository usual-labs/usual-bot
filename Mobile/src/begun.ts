/** Everything that reads what's kept on the phone, loaded by `index.ts` once it's all there. */
import * as Updates from 'expo-updates'
import App from '../App'
import { hearAnswers } from './answers'
import { tailscale } from './phone/tailnet'
import { show } from './Root'
import { noteStarted } from './updateOutcome'
import { hearWork } from './work'

if (Updates.isEnabled && !__DEV__) noteStarted()
tailscale.listen()
// Not in `App`: an answer typed on a notification starts this with no screen.
hearAnswers()
hearWork()
show(App)
