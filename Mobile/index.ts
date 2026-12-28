import './src/phone/globals'
import './src/phone/network'
import './src/phone/speech'
import { registerRootComponent } from 'expo'
import { beginWith } from './src/moving/begin'
import { Root } from './src/Root'
import { startRecorder } from './src/watch/recorder'

startRecorder()
registerRootComponent(Root)
beginWith(() => require('./src/begun'))
