/** The Mac's ears and voice on Usual Bot Desktop's bridge. Import it right after `./desktopBridge`, as an app from a checkout has none. */
import { desk } from './desktopBridge'
import type { DesktopSaid, DesktopSpeech, DesktopSpeechPermission, DesktopWords } from '@shared/desktopSpeech'

/** What the page asked of it, and what it answers. */
export const mac = {
  permission: 'allowed' as DesktopSpeechPermission,
  hearing: null as number | null,
  hears: (words: Omit<DesktopWords, 'token'>) => desk.fire('words', { token: mac.hearing, ...words })
}

const did =
  (name: string) =>
  (...values: unknown[]): void =>
    void desk.did.push([name, values.length > 1 ? values : values[0]])

const speech: DesktopSpeech = {
  lists: async () => ({
    language: 'en-GB',
    languages: [
      { tag: 'en-GB', name: 'English (United Kingdom)' },
      { tag: 'sv-SE', name: 'Swedish (Sweden)' }
    ],
    voices: [
      { id: 'zoe', name: 'Zoe', lang: 'en-US', quality: 3 },
      { id: 'alva', name: 'Alva', lang: 'sv-SE', quality: 2 },
      { id: 'daniel', name: 'Daniel', lang: 'en-GB', quality: 1 }
    ]
  }),
  permission: async () => mac.permission,
  ask: async () => {
    did('askSpeech')()
    if (mac.permission === 'undecided') mac.permission = 'allowed'
    return mac.permission
  },
  hear: async (token, options) => {
    mac.hearing = token
    did('hear')(options)
    return null
  },
  sound: did('sound'),
  finish: did('finishHearing'),
  stop: did('stopHearing'),
  onWords: desk.listen('words') as (handler: (words: DesktopWords) => void) => () => void,
  say: (token, sentence) => {
    did('say')(sentence)
    void Promise.resolve().then(() => desk.fire('said', { token, ended: true }))
  },
  hush: did('hush'),
  onSaid: desk.listen('said') as (handler: (said: DesktopSaid) => void) => () => void,
  openSettings: did('speechSettings')
}

Object.assign((window as unknown as { usualBotDesktop: object }).usualBotDesktop, { speech })
