/**
 * The web client's own logic, running on the phone, from the same files: with your gateways, which
 * the phone reaches by itself (`phone/`), or as the page's demo, where nothing connects and nothing
 * is kept.
 */
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import { GatewayLink } from '@/gateway/link'
import { AppModel } from '@/model/AppModel'
import { ChatThread } from '@/model/chat/ChatThread'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { keepPlugin } from '@/model/checkup/keepPlugin'
import { offlineCache } from '@/model/offline/OfflineCache'
import { traceApp } from '@/model/report/trace'
import { watchApp } from '@/model/watch/gatewayWatch'
import { stopwatch, watch } from '@/model/watch/watch'
import { shareKnownBots } from './knownBots'
import { followOutside } from './outside'
import { crashReports } from './outside/crashReports'
import { phoneAccess } from './phone/access'
import { api, build, session, socketURL } from './phone/api'
import { GatewaySocket } from './phone/GatewaySocket'
import { push } from './push/push'
import { followSignIns } from './start/afterSignIn'

// Often opened by a notification, before what it's about is here.
ChatThread.placesLineAfterLoad = true

async function startApp(): Promise<AppModel> {
  const ms = stopwatch()
  const info = await api.app()
  watch('app.sign_ins', { ms: ms(), gateways: info.gateways.length })
  const app = new AppModel(info, {
    makeGateway: (summary) =>
      new GatewayModel({
        summary,
        cache: offlineCache,
        makeLink: (id, gateway) =>
          new GatewayLink(id, gateway, { url: socketURL('/api/ws'), socketFactory: () => new GatewaySocket(session(id)) as unknown as WebSocket })
      })
  })
  watchApp(app)
  traceApp(app)
  shareKnownBots(app)
  crashReports.start()
  phoneAccess.listen(app)
  push.listen(app)
  followSignIns(app)
  app.start()
  keepPlugin(app)
  leaveOutside = followOutside(app)
  watch('app.brain', { ms: ms() })
  return app
}

let running: Promise<AppModel> | null = null
let leaveOutside: (() => void) | null = null

/** The one app this process runs: its screens and an answer from a notification share it, whichever comes first. */
export function runningApp(): Promise<AppModel> {
  running ??= startApp().catch((error: unknown) => {
    running = null
    throw error
  })
  return running
}

/** Leaves the gateway, for the demo; `runningApp` comes back to it. */
export async function stopApp() {
  const app = await running?.catch(() => null)
  running = null
  leaveOutside?.()
  leaveOutside = null
  app?.stop()
}

const demoInfo: AppInfo = { build, demo: true, gateways: [] }

export function startDemo(): AppModel {
  // The page reads its demo's switches from its address; the phone has none.
  const app = createDemoApp(demoInfo, new URLSearchParams(''))
  watchApp(app)
  followSignIns(app)
  app.start()
  return app
}
