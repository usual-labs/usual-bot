/** Share Anonymous Usage on this iPhone (`Web/shared/usage.ts`): once a day, and only when you turned it on. */
import * as Updates from 'expo-updates'
import { AppState } from 'react-native'
import { countsAddress, UsageCounter } from '@shared/usage'
import { onWatch, safeWords, watch } from '@/model/watch/watch'

const key = 'usual-bot.usage'

/** The ID these screens were first published under: a way back from a stopped version has one of its own. */
export function versionNow(): string {
  if (Updates.isEmbeddedLaunch || !Updates.updateId) return 'installed'
  const manifest = Updates.manifest as { extra?: { returnsTo?: { ids?: string[] } } } | undefined
  return manifest?.extra?.returnsTo?.ids?.[0] ?? Updates.updateId
}

export const usage = new UsageCounter({
  app: 'iphone',
  version: versionNow(),
  store: {
    read: () => localStorage.getItem(key),
    write: (text) => (text === null ? localStorage.removeItem(key) : localStorage.setItem(key, text))
  },
  async send(count) {
    try {
      const answer = await fetch(countsAddress, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(count) })
      watch('usage.sent', { status: answer.status, days: count.days?.length ?? null })
      // Turned away for good: asking again with the same would only be turned away again.
      return answer.ok || answer.status === 400
    } catch (error) {
      // No network: the next time you open the app tries again.
      watch('usage.not_sent', { words: safeWords(error) })
      return false
    }
  }
})

/** At each start. An answer typed on a notification starts the app unseen, which isn't using it. */
export function countUsage() {
  onWatch((line) => usage.hear(line))
  if (AppState.currentState === 'active') void usage.seen()
  AppState.addEventListener('change', (state) => state === 'active' && void usage.seen())
}
