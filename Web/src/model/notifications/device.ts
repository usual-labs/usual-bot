/**
 * This device's place on a gateway's list of devices (the `usual-bot` plugin's `PUT /devices/<id>`). The
 * iPhone puts itself there for its push (`Mobile/src/push/push.ts`); the Mac says its alerts itself, and has
 * an ID only to report what you're reading, so your iPhone stays quiet about it (`presence.ts`).
 */
import type { GatewayHTTP } from '@/gateway/http'
import { type NotificationChoices, notificationChoices } from '@/model/notifications/choices'
import { type PluginStatus, UsualPlugin } from '@/model/plugin'
import { watch } from '@/model/watch/watch'

/**
 * Takes this device off a gateway it's signing out of, while the gateway still answers. One that no longer
 * does (a sign-in that ended) keeps the device until its push is refused.
 */
export async function leaveGateway(gatewayId: string, http: GatewayHTTP, choices: NotificationChoices = notificationChoices, timeoutMs = 4_000) {
  const known = choices.knownDeviceId(gatewayId)
  if (known) {
    const removal = http(`${UsualPlugin.path}/devices/${encodeURIComponent(known)}`, { method: 'DELETE' }).catch(() => undefined)
    await Promise.race([removal, new Promise((resolve) => setTimeout(resolve, timeoutMs))])
  }
  choices.wipeGateway(gatewayId)
}

/**
 * Takes the Mac app from before 0.24.0 off the gateway's list. It had push from Apple, and deleting it doesn't
 * take it off: macOS goes on showing what it's sent, beside this app's own notifications. Only that app ever
 * signed up as a Mac, under the Mac's name, so another Mac that still runs it keeps its place.
 */
export async function forgetOldMac(plugin: Pick<PluginStatus, 'path' | 'settings'>, http: GatewayHTTP, macName: () => Promise<string | null>) {
  const macs = (plugin.settings?.devices ?? []).filter((device) => device.platform === 'mac' && typeof device.id === 'string')
  const name = macs.length > 0 ? await macName().catch(() => null) : null
  for (const { id } of name === null ? [] : macs.filter((device) => device.name === name)) {
    // One that fails is tried again the next time the settings are read.
    const removed = await http(`${plugin.path}/devices/${encodeURIComponent(id as string)}`, { method: 'DELETE' }).then(() => true, () => false)
    watch('push.old_mac', { removed })
  }
}
