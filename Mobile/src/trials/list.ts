import type { Trial } from '@/model/watch/trials'
import { openSheet } from '../kit/pages'
import { navigation } from '../navigation'
import { privacyPage } from '../settings/PrivacyPage'

/** The iPhone's trials. The numbers are the plan's; the Mac has the rest (`Web/src/model/watch/macTrials.ts`). */
export const phoneTrials: Trial[] = [
  {
    id: 'long-call',
    number: 1,
    title: 'A long call, phone locked',
    steps: ['Start this, then open a Bot’s chat and tap the button at the end of the empty message box.', 'Talk for a minute, then lock the iPhone and put it away.', 'Keep talking now and then for ten minutes. Take a real call or start music in between if you can.', 'Unlock, look at the call over the message box, hang up.'],
    passes: 'The Bot heard and answered you all the way through, and the sound was right after the interruption.'
  },
  {
    id: 'long-chat',
    number: 2,
    title: 'Your longest chat, beside today’s app',
    steps: ['Open your longest chat here. Scroll up fast, then tap the arrow back to the newest.', 'Ask for a long answer, and scroll while it writes.', 'Switch between three chats, back and forth.', 'Do the same in your real Usual Bot.'],
    passes: 'You can’t tell which one is slower.'
  },
  {
    id: 'message-box',
    number: 4,
    title: 'Writing, dictating and copying',
    steps: ['Write three lines, fix a word in the middle, then send.', 'Copy a picture anywhere and paste it in the message box.', 'Tap the microphone and dictate two sentences. Then hold it, talk, and let go to send.', 'Hold a message to pick some of its words and copy them.', 'Turn the text size up in Settings, and look at the box again.'],
    passes: 'Nothing jumped, no word was lost, and it felt like Messages.'
  },
  {
    id: 'real-push',
    number: 5,
    title: 'Real notifications, with the Bot’s picture',
    steps: [
      'In Notification Test, choose push-test, turn on Real Notifications and send a test.',
      'Send push-test a message here, then close the app and lock the iPhone. Keep its chat closed on your Mac, or nothing notifies.',
      'Answer from the notification.',
      'Ask it for something that needs your OK, such as deleting a folder it made in /tmp, and allow that from the notification.',
      'Check that Usual Bot said nothing about push-test, and still tells you about another Bot.'
    ],
    passes: 'Each one came once, within a few seconds, with the Bot’s picture and words, and your answers arrived.'
  },
  {
    id: 'phone-tools',
    number: 6,
    title: 'Siri, sharing, and your calendar',
    steps: [
      'In Photos, share a picture to a Bot with Usual Bot Trial. Share a page from Safari too.',
      'Close the app fully. Say “Ask a Bot with Usual Bot Trial” to Siri, or run it in Shortcuts.',
      'In Settings › Privacy › What Bots Can Use, turn on See Your Calendar for one Bot. Ask it here what you have tomorrow.',
      'Close the app fully, then ask the same Bot the same thing through Siri.'
    ],
    passes: 'All of it arrived and was answered, also with the app closed.'
  },
  {
    id: 'tailscale',
    number: 7,
    title: 'Tailscale inside the app',
    steps: ['Turn off the Tailscale app’s VPN on this iPhone.', 'Open Settings › Privacy › Tailscale here, turn it on and sign in. It adds a new device to your tailnet.', 'Chat, open a picture, and call a Bot.', 'Leave the app for ten minutes and come back.', 'Turn it off here, and your VPN back on.'],
    passes: 'It connected within a few seconds each time, and nothing worked worse than with the VPN.'
  },
  {
    id: 'files',
    number: 8,
    title: 'Photos, files and leaving mid-send',
    steps: ['Send three photos at once, then a video, then a PDF.', 'Send a big video and leave the app at once. Come back a minute later.', 'Ask a Bot for a file, then open it and share it.', 'Turn on Airplane Mode, send a message, and turn it off again.'],
    passes: 'Everything arrived once, and nothing was lost by leaving.'
  },
  {
    id: 'bots-screen',
    number: 9,
    title: 'Watching a Bot’s computer and browser',
    steps: ['Open a Bot that has a computer, and tap the screen at the top.', 'Pinch to look closer, tap something, and type a word.', 'Do the same with its browser.', 'Leave the app for a minute and come back.'],
    passes: 'You could read it, hit what you aimed at, and it came back by itself.'
  },
  {
    id: 'moving',
    number: 14,
    title: 'Moving over from today’s app',
    steps: ['Open the rehearsal below and run it.', 'Read each line: everything should have a tick.', 'Run it once more.'],
    passes: 'Every line has a tick, both times. It uses made-up sign-ins and drafts only.'
  }
]

const privacy = () => openSheet(privacyPage)

/** Where a trial's own screen is, for the ones that have one. */
export const trialScreens: Partial<Record<string, { title: string; open: () => void }>> = {
  'real-push': { title: 'Open Notification Test', open: () => navigation.navigate('NotificationTest') },
  'phone-tools': { title: 'Open What Bots Can Use', open: privacy },
  tailscale: { title: 'Open Tailscale', open: privacy },
  moving: { title: 'Open the Rehearsal', open: () => navigation.navigate('Moving') }
}
