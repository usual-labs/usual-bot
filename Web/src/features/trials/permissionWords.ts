/** Why macOS is about to ask, said before it does; once it has asked, only System Settings changes the answer (UsualUI's `ScreenContextStatus`). */
import type { DesktopPermission } from '@shared/desktopTrials'

const why: Record<DesktopPermission, { ask: string; settings: string }> = {
  accessibility: {
    ask: 'macOS will ask to let Usual Bot use Accessibility. It reads the selection only when you ask.',
    settings: 'Turn on Accessibility for Usual Bot, then try again.'
  },
  screenRecording: {
    ask: 'macOS will ask to let Usual Bot record the screen. It only takes a picture when you ask.',
    settings: 'Turn on Screen Recording for Usual Bot, then try again.'
  },
  inputMonitoring: {
    ask: 'macOS will ask to let Usual Bot monitor input. It watches only the key you chose.',
    settings: 'Turn on Input Monitoring for Usual Bot, then come back here.'
  }
}

export const permissionWords = (permission: DesktopPermission, asked: boolean): string => why[permission][asked ? 'settings' : 'ask']
