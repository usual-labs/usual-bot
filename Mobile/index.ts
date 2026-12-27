import './src/phone/globals'
import './src/phone/network'
import './src/phone/speech'
import { startRecorder } from './src/watch/recorder'
import { registerRootComponent } from 'expo'
import App from './App'
import { hearAnswers } from './src/answers'
import { tailscale } from './src/phone/tailnet'
import { hearWork } from './src/work'

startRecorder()
tailscale.listen()
// Not in `App`: an answer typed on a notification starts this with no screen.
hearAnswers()
hearWork()
registerRootComponent(App)
