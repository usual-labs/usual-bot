import './src/phone/globals'
import { registerRootComponent } from 'expo'
import App from './App'
import { hearAnswers } from './src/answers'

// Not in `App`: an answer typed on a notification starts this with no screen.
hearAnswers()
registerRootComponent(App)
