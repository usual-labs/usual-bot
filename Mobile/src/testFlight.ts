/**
 * A version that new screens can't bring: something native changed, or the build is about to expire, so it's a new
 * install, and only TestFlight makes one. Without it this iPhone gets no more new screens, and nothing would say so.
 * An app can't ask TestFlight, so our server does (`/v1/latest` in `Services/updates`): it names only a build everyone
 * can install, and is sent nothing but the question.
 */
import Constants from 'expo-constants'
import { Linking } from 'react-native'
import { local } from '@/lib/storage'
import { Observable } from '@/model/observable'
import { safeWords, watch } from '@/model/watch/watch'

const latestURL = 'https://bot.usual.dev/v1/latest'
const putOffKey = 'testflight.put-off'
/** iOS starts the app again many times a day, so Not Now has to outlast that. Not for good: the build stops opening in the end. */
const quietMs = 7 * 24 * 3_600_000

interface Build {
  /** When it was uploaded, `YYYYMMDDHHMM` in UTC: a later one is newer. */
  build: string
  /** The app's Apple ID, for its page in TestFlight. */
  app: string
}

const isBuild = (text: unknown): text is string => typeof text === 'string' && /^\d{12}$/.test(text)

class TestFlight extends Observable {
  /** The newer build that's waiting there, if there is one. */
  newer: Build | null = null
  private isDemo = false

  async look() {
    // The installed app's own, whichever screens it runs. One built on a Mac between releases has no such number, and isn't TestFlight's.
    const mine = Constants.platform?.ios?.buildNumber
    if (!isBuild(mine) || this.isDemo) return
    try {
      const response = await fetch(latestURL)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const { app, ios } = (await response.json()) as { app?: unknown; ios?: { build?: unknown } | null }
      const build = ios?.build
      this.show(isBuild(build) && build > mine && typeof app === 'string' && /^\d+$/.test(app) ? { build, app } : null)
    } catch (error) {
      // What was known stays: the next time you open the app asks again.
      watch('update.testflight_failed', { words: safeWords(error) })
    }
  }

  show(newer: Build | null) {
    if (newer?.build === this.newer?.build) return
    if (newer) watch('update.testflight', { build: newer.build })
    this.newer = newer
    this.changed()
  }

  /** One that isn't there, to take a picture of: the real answer doesn't take it away. */
  showDemo() {
    this.isDemo = true
    this.show({ build: '209901010000', app: '0' })
  }

  /** Whether you've said Not Now to this one, or gone to get it, in the last week. */
  get isPutOff(): boolean {
    const before = local.getJSON<{ build: string; at: number } | null>(putOffKey, null)
    return before !== null && before.build === this.newer?.build && Date.now() - before.at < quietMs
  }

  putOff() {
    if (this.newer) local.setJSON(putOffKey, { build: this.newer.build, at: Date.now() })
  }

  /** Its page in TestFlight. Rejects when TestFlight isn't on this iPhone. */
  async open() {
    watch('update.testflight_opened')
    await Linking.openURL(`itms-beta://beta.itunes.apple.com/v1/app/${this.newer?.app}`)
  }
}

export const testFlight = new TestFlight()
