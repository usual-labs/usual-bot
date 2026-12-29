/**
 * What a sign-in leads to, over the app's own screens and one at a time: You're in, the first Bot or
 * Bring Over, as the Welcome's choice says; and the Bots an import brought. Not a component: the
 * screens that ask are gone by the time these show.
 */
import { bringOverRequests, openBringOver } from '@/features/bringOver/BringOverFlow'
import type { AppModel } from '@/model/AppModel'
import { bringOverArrival, bringOverStore, finishBringOver } from '@/model/bringOver/bringingOver'
import { firstRun } from '@/model/firstRun'
import { mainBot } from '@/model/mainBot'
import type { Observable } from '@/model/observable'
import { holdSheet, type Page } from '../kit/pages'
import { areChatsUp, navigation } from '../navigation'
import { arrivalPage } from './Arrival'
import { firstBotPage } from './FirstBot'
import { askAboutSetups } from './setupOffers'
import { youreInPage } from './YoureIn'

interface Sheet {
  /** The same for as long as it's the same sheet. */
  key: string
  page: () => Page
  closed: () => void
}

/** The running app's; the demo takes over from yours, and back. */
let look: () => void = () => undefined
// Here, as the file loads: the screens keep only what listened before they were there.
navigation.addListener('ready' as never, () => look())

export function followSignIns(app: AppModel) {
  // Made now, so it hears a sign-in.
  const run = firstRun(app)
  askAboutSetups(app)
  let shown: { key: string; close: () => void } | null = null
  /** The gateway whose screens are up. Another's replace them, and a sheet over the old ones would go too. */
  let upFor: string | null = null
  let heard: Observable[] = []
  let deaf: Array<() => void> = []

  /** An import's Bots arrive in the list, once the main Bot's reply has ended. */
  const hearImport = () => {
    const gateway = app.active
    const isMoving = gateway !== null && bringOverStore.pending?.gateway === gateway.id
    const main = isMoving ? mainBot(gateway) : null
    const now = isMoving ? [gateway, main && gateway.existingThread(main.id)].filter((model) => model != null) : []
    if (now.length === heard.length && now.every((model, index) => model === heard[index])) return
    for (const stop of deaf) stop()
    heard = now
    deaf = now.map((model) => model.subscribe(next))
  }

  const wanted = (): Sheet | null => {
    const gateway = app.active
    if (!gateway || app.showsConnect) return null
    if (run.youreIn === gateway.id) return { key: `in ${gateway.id}`, page: () => youreInPage(gateway), closed: () => run.closeYoureIn() }
    if (run.requestedFirstBot) return { key: 'first', page: () => firstBotPage(gateway), closed: () => run.closeFirstBot() }
    const arrival = bringOverRequests.shown ? null : bringOverArrival(gateway)
    if (arrival) return { key: `here ${arrival.moving.startedAt}`, page: () => arrivalPage(gateway, arrival), closed: () => finishBringOver(gateway) }
    return null
  }

  function next() {
    hearImport()
    const sheet = wanted()
    if (shown && shown.key === sheet?.key) return
    const before = shown
    shown = null
    before?.close()
    if (!areChatsUp() || app.showsConnect || upFor !== app.active?.id) return
    if (sheet) {
      const mine = { key: sheet.key, close: () => undefined as void }
      shown = mine
      mine.close = holdSheet(sheet.page(), () => {
        if (shown !== mine) return
        shown = null
        sheet.closed()
      })
    } else if (run.requestedBringOver && app.active) {
      run.tookBringOver()
      openBringOver()
    }
  }

  look = () => {
    upFor = areChatsUp() ? (app.active?.id ?? null) : null
    next()
  }
  for (const model of [app, run, bringOverStore, bringOverRequests]) model.subscribe(next)
}
