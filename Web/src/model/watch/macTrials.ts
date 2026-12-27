/**
 * The Mac's trials of Usual Bot in Electron (Desktop/), for its Trials window. The numbers are the
 * plan's and don't change; the steps say what's really built (docs/agents/desktop.md › Trials).
 */
import type { Trial } from '@/model/watch/trials'

export const macTrials: Trial[] = [
  {
    id: 'day',
    number: 3,
    title: 'A normal day in Electron',
    steps: [
      'Use this app, packaged or from pnpm live, instead of the Mac app for a working day: read, send, search, share files, answer questions.',
      'Leave it open while you do other things, and let the Mac sleep once.',
      'Open your longest chat and scroll through it. Open it again after an hour.',
      'When something feels slow or wrong, press ⌃⌥⌘M right then, in any app.'
    ],
    passes: 'You didn’t reach for the Mac app. It froze no more than twice, no chat took over a second to open, and memory stayed under 700 MB.'
  },
  {
    id: 'capture',
    number: 10,
    title: 'Keys and capture from other apps',
    steps: [
      'In Safari, press ⌥Space (⌃⌥Space while the Mac app is open, as it has that key). Ask a Bot something and read the reply there. Esc closes it.',
      'Do it again over a full-screen app and on another Space.',
      'Select some text in another app, open the panel and choose “Add what’s selected”. macOS asks for Accessibility the first time.',
      'Choose “Add a picture of its window”. The first time, macOS asks for Screen Recording and wants Usual Bot to quit and open again.',
      'Choose a key below, allow Input Monitoring, then hold the key in another app, say something and let go.',
      'Look at the menu bar item while a Bot works and while one waits on you.'
    ],
    passes: 'The app you were in stayed in front each time. The panel showed at once, the first word after holding the key wasn’t cut off, and the right text and window came through.'
  },
  {
    id: 'calls',
    number: 11,
    title: 'Calls and dictation on the Mac',
    steps: [
      'Call a Bot and talk for five minutes. Interrupt it twice.',
      'During the call, put on or take off your headphones.',
      'Hide the window during a call and keep talking.',
      'Let the Mac sleep during a call, wake it, and see what the call says.',
      'Dictate a long message, with a pause of ten seconds in it.'
    ],
    passes: 'The Bot never answered its own voice, no word was cut off, the sound went on with the window hidden, and after sleep the call either went on or said it ended.'
  },
  {
    id: 'extras',
    number: 12,
    title: 'Apple’s extras',
    steps: [
      'Close every window. Usual Bot stays in the menu bar. Have a Bot finish something, and click the alert.',
      'Turn on Open at Login below, then log out and in again.',
      'In Safari, choose Share, then Usual Bot Desktop, pick a Bot and send. Turn it on under Edit Extensions the first time.',
      'Right-click the desktop, choose Edit Widgets, and add Usual Bot Desktop’s.',
      'In Shortcuts, search for “Usual Bot Desktop”. Run Message a Bot, then Ask a Bot.'
    ],
    passes: 'Every alert came and opened the right chat. The share and the shortcut arrived in the right place within two seconds, and the widget changed within a minute.'
  },
  {
    id: 'updates',
    number: 13,
    title: 'Signing and updates',
    steps: [
      'In Terminal, in the Desktop folder, run pnpm rehearse:update with your certificate in USUALBOT_DESKTOP_SIGN. It makes two small demo builds and serves the newer one on this Mac only.',
      'Open the older build it names. In its menu, choose Check for Updates.',
      'When it says the update is ready, choose Restart to Update.',
      'Check that it opens again with the newer version, and that nothing asked for your password.'
    ],
    passes: 'The older build became the newer one by itself, and opened again in under 20 seconds.',
    waitsFor: 'Only this Mac can open these builds. Another Mac needs a Developer ID certificate and Apple’s notarizing, which need the Apple Developer account.'
  },
  {
    id: 'move',
    number: 14,
    title: 'Moving people over',
    steps: ['Choose Rehearse below. It moves made-up gateways, drafts, unsent messages and settings from the Mac app’s format to this one’s, in memory.', 'Read the counts it gives.'],
    passes: 'Every made-up item arrived, in well under a second.',
    waitsFor: 'It has only met made-up files. Moving your own needs your word first, and everyone signs in to each gateway again, as another app can’t read the Mac app’s sign-ins.'
  }
]
