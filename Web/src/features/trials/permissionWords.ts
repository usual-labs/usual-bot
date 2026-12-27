/** Why macOS is about to ask, said before it does; once it has asked, only System Settings changes the answer. */
import type { DesktopPermission } from '@shared/desktopTrials'

const why: Record<DesktopPermission, { ask: string; settings: string }> = {
  accessibility: {
    ask: 'To read the text you selected in another app, Usual Bot needs Accessibility. macOS asks next. It reads the selection only when you add it.',
    settings: 'To read selected text, turn on Usual Bot in Privacy & Security › Accessibility, then try again.'
  },
  screenRecording: {
    ask: 'To take a picture of another app’s window, Usual Bot needs Screen Recording. macOS asks next. It takes one only when you add it.',
    settings: 'To take a picture of a window, turn on Usual Bot in Privacy & Security › Screen & System Audio Recording. macOS then quits and opens Usual Bot.'
  },
  inputMonitoring: {
    ask: 'To notice the key you hold while you’re in another app, Usual Bot needs Input Monitoring. macOS asks next. It listens for that one key and keeps nothing you type.',
    settings: 'To notice the key in other apps, turn on Usual Bot in Privacy & Security › Input Monitoring, then come back here.'
  }
}

export const permissionWords = (permission: DesktopPermission, asked: boolean): string => why[permission][asked ? 'settings' : 'ask']
