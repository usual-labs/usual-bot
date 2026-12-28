import { app, net } from 'electron'
import { countsAddress, UsageCounter } from '../../Web/shared/usage.js'
import { onWatch, safeWords, watch } from '../../Web/src/model/watch/watch.js'
import type { PageIPC } from './fromPage.js'
import type { SettingsFile } from './settings.js'

/**
 * Share Anonymous Usage on this Mac (Web/shared/usage.ts): once a day, and only when you turned it on.
 * It's here because the page can reach only its own server. A demo and a checkout count nothing, and
 * Settings doesn't show it there.
 */
export function countUsage(ipc: PageIPC, settings: SettingsFile, isReal: boolean) {
  const usage = new UsageCounter({
    app: 'mac',
    version: app.getVersion(),
    store: { read: () => settings.get().usage ?? null, write: (text) => settings.set({ usage: text }) },
    async send(count) {
      try {
        const answer = await net.fetch(countsAddress, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(count) })
        watch('usage.sent', { status: answer.status, days: count.days?.length ?? null })
        // Turned away for good: asking again with the same would only be turned away again.
        return answer.ok || answer.status === 400
      } catch (error) {
        // No network: the next time you use the app tries again.
        watch('usage.not_sent', { words: safeWords(error) })
        return false
      }
    }
  })
  ipc.handle<boolean | null>('desktop:usage', null, () => (isReal ? usage.isOn : null))
  ipc.handle<boolean | null>('desktop:usage-turn', null, (on) => {
    if (!isReal) return null
    usage.turn(on === true)
    return usage.isOn
  })
  if (!isReal) return
  onWatch((line) => usage.hear(line))
  app.on('did-become-active', () => void usage.seen())
}
