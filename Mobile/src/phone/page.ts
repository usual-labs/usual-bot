/** Stands in for `@/lib/page`: whether the app is on screen and has a network, as iOS says. */
import * as Network from 'expo-network'
import { AppState } from 'react-native'

type Listener = () => void

const visibility = new Set<Listener>()
const focus = new Set<Listener>()
const network = new Set<Listener>()
const tell = (listeners: Set<Listener>) => [...listeners].forEach((listener) => listener())
const on = (listeners: Set<Listener>) => (listener: Listener) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// `inactive` is still on screen: the app switcher, Control Center, an alert over it.
let isVisible = AppState.currentState !== 'background'
let isActive = AppState.currentState === 'active' || AppState.currentState === 'unknown'
AppState.addEventListener('change', (state) => {
  const wasVisible = isVisible
  isVisible = state !== 'background'
  isActive = state === 'active'
  if (wasVisible !== isVisible) tell(visibility)
  tell(focus)
})

let hasNetwork = true
let networkKind: string | null = null
const heard = (state: Network.NetworkState) => {
  hasNetwork = state.isConnected !== false
  networkKind = state.type ?? null
  // Also when it only moved, from Wi-Fi to mobile, and when iOS tells the same one again: the link knows which (`networkKind`).
  tell(network)
}
Network.getNetworkStateAsync().then(heard, () => undefined)
Network.addNetworkStateListener(heard)

export const page = {
  get isVisible() {
    return isVisible
  },
  get isFocused() {
    return isActive
  },
  /** On screen, it's the app you're in: not active is only Control Center or an alert over it. */
  showsBehindApps: false,
  get hasNetwork() {
    return hasNetwork
  },
  /** Wi-Fi, mobile… A VPN that takes everything hides which: then a move isn't told apart, and the heartbeat finds a dead socket. */
  get networkKind() {
    return networkKind
  },
  /** No page to reach: the phone dials the gateway itself. */
  reached: null as { isSecureContext: boolean; origin: string } | null,
  onVisibility: on(visibility),
  onFocus: on(focus),
  onNetwork: on(network),
  /** Going to the background is what iOS tells; it doesn't say when it ends the app. */
  onLeaving: (_listener: Listener) => () => undefined
}
