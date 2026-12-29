/** Stands in for `@/components/announce`: says something with VoiceOver, without moving to it. */
import { AccessibilityInfo } from 'react-native'

export function announce(text: string) {
  if (text) AccessibilityInfo.announceForAccessibility(text)
}
