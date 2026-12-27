/**
 * The web client's own logic, running on the phone: the same gateways, Bots and chats the page
 * makes in demo mode, from the same files. Nothing connects and nothing is kept.
 */
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import type { AppModel } from '@/model/AppModel'

const info: AppInfo = { build: { version: 'trial', build: 0, commit: '' }, demo: true, gateways: [], allowedGateways: [] }

export function startBrain(): AppModel {
  // The page reads its demo's switches from its address; the phone has none.
  const app = createDemoApp(info, new URLSearchParams(''))
  app.start()
  return app
}
