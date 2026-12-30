// The phone's own `Headers` and `Response`, not Node's: they know less (src/phone/globals.ts).
const { Headers, Response } = require('whatwg-fetch')
Object.assign(global, { Headers, Response })

// What the phone's engine lacks and Node has; the app brings its own (src/phone/globals.ts).
// Not brought: a shared file that starts to use it should fail here.
delete Array.prototype.toSorted
for (const name of ['ListFormat', 'PluralRules', 'RelativeTimeFormat', 'Segmenter', 'DisplayNames']) delete Intl[name]
// A match's named groups: on the phone `groups` is never there, and reading it ended the app.
const { exec } = RegExp.prototype
RegExp.prototype.exec = function (text) {
  const match = exec.call(this, text)
  if (match) match.groups = undefined
  return match
}

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'))
// What the swipe (SwipeToReply.tsx) asks of these two: their own stand-ins look for a phone as they load.
jest.mock('react-native-worklets', () => ({ scheduleOnRN: (call, ...given) => call(...given), isWorkletFunction: () => false }))
jest.mock('react-native-reanimated', () => {
  const { useRef } = require('react')
  const { View } = require('react-native')
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: (component) => component },
    // The gesture library's: its events reach the swipe the plain way here.
    isSharedValue: () => false,
    useEvent: () => () => {},
    useHandler: () => ({ context: {}, doDependenciesDiffer: false }),
    useComposedEventHandler: () => () => {},
    setGestureState: () => {},
    makeMutable: (value) => ({ value }),
    useSharedValue: (value) => useRef({ value }).current,
    useAnimatedStyle: (style) => style(),
    useReducedMotion: () => false,
    withSpring: (value) => value,
    withTiming: (value) => value,
    withRepeat: (value) => value,
    cancelAnimation: () => {},
    Easing: { out: (curve) => curve, quad: (value) => value }
  }
})
// A row's swipes: here it's the row, and what's behind it.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  const React = require('react')
  const { View } = require('react-native')
  return { __esModule: true, default: ({ children, renderLeftActions, renderRightActions }) => React.createElement(View, null, renderLeftActions?.({ value: 0 }, { value: 0 }), renderRightActions?.({ value: 0 }, { value: 0 }), children), SwipeDirection: { LEFT: 'left', RIGHT: 'right' } }
})
// The list and the Markdown view are native; here they're what they'd be given.
jest.mock('@legendapp/list/keyboard', () => {
  const React = require('react')
  const { ScrollView } = require('react-native')
  return {
    KeyboardAwareLegendList: ({ data, renderItem, keyExtractor, ListHeaderComponent, onScroll, onTouchStart, onTouchEnd }) => React.createElement(ScrollView, { onScroll, onTouchStart, onTouchEnd, testID: 'messages' }, ListHeaderComponent, data.map((item, index) => React.createElement(React.Fragment, { key: keyExtractor(item) }, renderItem({ item, index })))),
    useKeyboardChatComposerInset: () => ({ contentInsetEndAdjustment: { value: 0 }, onComposerLayout: () => {} })
  }
})
jest.mock('react-native-enriched-markdown', () => {
  const React = require('react')
  const { Text } = require('react-native')
  return { EnrichedMarkdownText: ({ markdown }) => React.createElement(Text, null, markdown) }
})
// What the phone keeps and tells, in memory. `phoneKeeps` is for tests to look at and empty.
global.phoneKeeps = { keychain: new Map(), files: new Map() }
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'afterFirstUnlockThisDeviceOnly',
  getItemAsync: async (key) => global.phoneKeeps.keychain.get(key) ?? null,
  setItemAsync: async (key, value) => void global.phoneKeeps.keychain.set(key, value),
  deleteItemAsync: async (key) => void global.phoneKeeps.keychain.delete(key)
}))
jest.mock('expo-file-system', () => {
  const at = (parts) => parts.map((part) => part.path ?? part).join('/')
  class File {
    constructor(...parts) {
      this.path = at(parts)
      this.name = this.path.split('/').at(-1)
    }
    get exists() {
      return global.phoneKeeps.files.has(this.path)
    }
    get uri() {
      return this.path
    }
    async move(to) {
      global.phoneKeeps.files.set(to.path, this.textSync())
      this.delete()
    }
    textSync() {
      return global.phoneKeeps.files.get(this.path)
    }
    async text() {
      return this.textSync()
    }
    write(text) {
      global.phoneKeeps.files.set(this.path, text)
    }
    delete() {
      global.phoneKeeps.files.delete(this.path)
    }
  }
  class Directory {
    constructor(...parts) {
      this.path = at(parts)
    }
    create() {}
    get exists() {
      return this.list().length > 0
    }
    get size() {
      return this.list().reduce((sum, file) => sum + file.textSync().length, 0)
    }
    delete() {
      for (const file of this.list()) file.delete()
    }
    list() {
      return [...global.phoneKeeps.files.keys()].filter((path) => path.startsWith(`${this.path}/`)).map((path) => new File(path))
    }
  }
  return { File, Directory, Paths: { document: 'documents', cache: 'caches' } }
})
jest.mock('expo-crypto', () => {
  const { webcrypto } = require('node:crypto')
  return { getRandomValues: (array) => webcrypto.getRandomValues(array), randomUUID: () => webcrypto.randomUUID(), digest: (name, data) => webcrypto.subtle.digest(name, data), CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (name, text) => require('node:crypto').createHash(name).update(text).digest('hex') }
})
jest.mock('expo-network', () => ({ getNetworkStateAsync: async () => ({ isConnected: true }), addNetworkStateListener: () => ({ remove: () => {} }) }))
jest.mock('expo-updates', () => ({ isEnabled: false, createdAt: null, useUpdates: () => ({ isUpdatePending: false }), checkForUpdateAsync: async () => ({ isAvailable: false }), fetchUpdateAsync: async () => ({}), reloadAsync: async () => {} }))
// Pickers and a web view are the phone's; the tests don't open them.
jest.mock('react-native-webview', () => ({ WebView: () => null }))
jest.mock('expo-image-picker', () => ({ UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' } }))
jest.mock('expo-document-picker', () => ({}))
jest.mock('expo-clipboard', () => ({}))
jest.mock('expo-audio', () => ({ setAudioModeAsync: async () => {}, useAudioPlayer: () => ({ play() {}, pause() {}, setPlaybackRate() {}, seekTo: async () => {} }), useAudioPlayerStatus: () => ({ playing: false, currentTime: 0, duration: 0 }) }))
jest.mock('@react-native-community/slider', () => () => null)
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({ play() {}, pause() {}, addListener: () => ({ remove() {} }) }), VideoView: () => null }))
jest.mock('expo-web-browser', () => ({}))
jest.mock('expo-image-manipulator', () => ({}))
