/**
 * Port of HermesKit/Stores/AppModel+Messaging.swift's `messaging` and `messagingChanged`: each
 * gateway's messaging apps, made when Settings first asks and kept while the gateway is in use.
 * `pairing.changed` and `platforms.changed` reread them, and so does the link coming back.
 */
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { attachToGateways } from '@/model/gateway/attachments'
import { GatewayStore } from '@/model/gateway/store'
import { local } from '@/lib/storage'
import { DemoMessaging } from '@/model/messaging/demoMessaging'
import { type DeniedStore, type MessagingCall, MessagingApps } from '@/model/messaging/messagingApps'
import { errorWords } from '@/gateway/errors'

const all = new WeakMap<GatewayModel, MessagingApps>()

function deniedKey(gatewayId: string) {
  return `messaging.denied.${gatewayId}`
}

/** The requests Deny hid, per gateway, in this browser. */
function deniedStore(gatewayId: string): DeniedStore {
  return {
    get: () => {
      const ids = local.getJSON<unknown>(deniedKey(gatewayId), [])
      return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
    },
    set: (ids) => local.setJSON(deniedKey(gatewayId), ids.length > 0 ? ids : undefined)
  }
}

/** The gateway's messaging apps. Call `refresh()` and `refreshPairing()` to load them. */
export function messagingApps(gateway: GatewayModel): MessagingApps {
  let apps = all.get(gateway)
  if (apps) return apps
  if (gateway.isDemo) {
    const fake = new DemoMessaging()
    const demo = new MessagingApps(async (method, path, body) => {
      // A gateway takes a moment, so progress shows.
      await new Promise((resolve) => setTimeout(resolve, 400))
      return fake.answer(method, path, body)
    }, memoryStore())
    fake.changed = () => void demo.refresh()
    apps = demo
  } else {
    // Our server's relay has no timeout of its own, so the browser's is the one that applies.
    const call: MessagingCall = (method, path, body) => {
      const http = gateway.http
      if (!http) return Promise.reject(new Error(errorWords.notConnected))
      return http(path, { method, body: method === 'GET' ? undefined : (body ?? undefined) })
    }
    apps = new MessagingApps(call, deniedStore(gateway.id))
  }
  all.set(gateway, apps)
  return apps
}

/** The demo's: each visit starts with its request waiting, even if the last one denied it. */
function memoryStore(): DeniedStore {
  let ids: string[] = []
  return { get: () => ids, set: (next) => void (ids = next) }
}

GatewayStore.onWipe((gatewayId) => local.set(deniedKey(gatewayId), null))

attachToGateways((model) => {
  const stopEvents = model.events.on('event', (event) => {
    const type = event.type as string
    if (type === 'pairing.changed' || type === 'platforms.changed') all.get(model)?.eventArrived(type)
  })
  // Back online: someone may have asked meanwhile, and an app may have connected.
  const stopOnline = model.events.on('online', () => {
    const apps = all.get(model)
    if (!apps) return
    void apps.refreshPairing()
    if (apps.phase.kind === 'ready') void apps.refresh()
  })
  return () => {
    stopEvents()
    stopOnline()
  }
})
