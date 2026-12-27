/**
 * The web client's own logic, running on the phone, from the same files: with your gateways, which
 * the phone reaches by itself (`phone/`), or as the page's demo, where nothing connects and nothing
 * is kept.
 */
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import { GatewayLink } from '@/gateway/link'
import { AppModel } from '@/model/AppModel'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { offlineCache } from '@/model/offline/OfflineCache'
import { api, session, socketURL } from './phone/api'
import { GatewaySocket } from './phone/GatewaySocket'

export async function startApp(): Promise<AppModel> {
  const app = new AppModel(await api.app(), {
    makeGateway: (summary) =>
      new GatewayModel({
        summary,
        cache: offlineCache,
        makeLink: (id, gateway) =>
          new GatewayLink(id, gateway, { url: socketURL('/api/ws'), socketFactory: () => new GatewaySocket(session(id)) as unknown as WebSocket })
      })
  })
  app.start()
  return app
}

const demoInfo: AppInfo = { build: { version: 'trial', build: 0, commit: '' }, demo: true, gateways: [], allowedGateways: [] }

export function startDemo(): AppModel {
  // The page reads its demo's switches from its address; the phone has none.
  const app = createDemoApp(demoInfo, new URLSearchParams(''))
  app.start()
  return app
}
