/**
 * This device's place on a gateway's list of devices (the `usual-bot` plugin's `PUT /devices/<id>`). The
 * iPhone puts itself there for its push (`Mobile/src/push/push.ts`); the Mac says its alerts itself, and has
 * an ID only to report what you're reading, so your iPhone stays quiet about it (`presence.ts`).
 */
import type { GatewayHTTP } from '@/gateway/http'
import { type NotificationChoices, notificationChoices } from '@/model/notifications/choices'
import { UsualPlugin } from '@/model/plugin'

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
