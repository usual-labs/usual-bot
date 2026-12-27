import './src/phone/globals'
import { startRecorder } from './src/watch/recorder'
import { registerRootComponent } from 'expo'
import App from './App'
import { hearAnswers } from './src/answers'

startRecorder()
// Not in `App`: an answer typed on a notification starts this with no screen.
hearAnswers()
registerRootComponent(App)
