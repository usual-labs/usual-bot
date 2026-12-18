/**
 * What this browser can do about notifications, and its Web Push subscriptions: the web's stand-in
 * for the Mac's `UNUserNotificationCenter` and `PushRelay` registration (App/PushRegistration.swift).
 *
 * Each gateway signs its pushes with its own key (VAPID), and a service worker registration holds
 * one subscription for one key. So each gateway gets a registration of its own, at the scope
 * `/push/<gateway>/<device>/` (no page lives there; it only owns the subscription), and the main
 * one at `/` serves the installable app. The scope names the device, so the worker can sign up
 * again by itself when the browser renews the subscription (`pushsubscriptionchange` in sw.js), and
 * dropping the registration ends the subscription, which makes the plugin forget the device the
 * next time it pushes (404 or 410).
 */

/** Why this browser can't take Web Push here, or that it can. */
export type PushSupport =
  /** It can, once you allow notifications. */
  | 'ready'
  /** Plain `http` that isn't localhost: no service worker and no notifications (not a secure context). */
  | 'insecure'
  /** Safari on iPhone or iPad sends Web Push only to a Home Screen app. */
  | 'homeScreen'
  /** This browser has no Web Push at all. */
  | 'unsupported'

export type Permission = NotificationPermission | 'unsupported'

export interface PushPlatform {
  support(): PushSupport
  permission(): Permission
  /** Asks to notify; browsers want a click to ask from. */
  requestPermission(): Promise<Permission>
  /** This browser's subscription for a gateway and device, made with `key`; one made with another key is made again. */
  subscribe(gatewayId: string, deviceId: string, key: string): Promise<PushSubscriptionJSON>
  /** Drops every subscription this browser has for a gateway. */
  unsubscribe(gatewayId: string): Promise<void>
  /** "Chrome on Mac", as the plugin lists the device. */
  deviceName(): string
}

export function pushScope(gatewayId: string, deviceId: string): string {
  return `/push/${encodeURIComponent(gatewayId)}/${encodeURIComponent(deviceId)}/`
}

/** iPhone or iPad, including an iPad that says it's a Mac (iPadOS's desktop-class Safari). */
export function isAppleMobile(userAgent: string, maxTouchPoints = 0): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

/** Opened from the Home Screen or as an installed app, not in a browser tab. */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const legacy = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return legacy || window.matchMedia?.('(display-mode: standalone)').matches === true
}

/** "Chrome on Mac", "Safari on iPhone", "Firefox on Linux": what the plugin's device list says. */
export function deviceNameFrom(userAgent: string, maxTouchPoints = 0): string {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /OPR\//.test(userAgent)
      ? 'Opera'
      : /SamsungBrowser\//.test(userAgent)
        ? 'Samsung Internet'
        : /Firefox\/|FxiOS\//.test(userAgent)
          ? 'Firefox'
          : /Chrome\/|CriOS\//.test(userAgent)
            ? 'Chrome'
            : /Safari\//.test(userAgent)
              ? 'Safari'
              : 'A browser'
  const system = /iPhone|iPod/.test(userAgent)
    ? 'iPhone'
    : /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
      ? 'iPad'
      : /Android/.test(userAgent)
        ? 'Android'
        : /CrOS/.test(userAgent)
          ? 'ChromeOS'
          : /Mac OS X|Macintosh/.test(userAgent)
            ? 'Mac'
            : /Windows/.test(userAgent)
              ? 'Windows'
              : /Linux/.test(userAgent)
                ? 'Linux'
                : ''
  return system ? `${browser} on ${system}` : browser
}

/** The gateway's key as `GET /web-push` gives it (base64url), as the bytes `subscribe` takes. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(key.length / 4) * 4, '=')
  const binary = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function sameBytes(buffer: ArrayBuffer | null | undefined, bytes: Uint8Array): boolean {
  if (!buffer) return false
  const other = new Uint8Array(buffer)
  return other.length === bytes.length && other.every((byte, index) => byte === bytes[index])
}

/** Waits for a registration's worker to be running: `subscribe` needs an active one. */
async function activated(registration: ServiceWorkerRegistration): Promise<ServiceWorkerRegistration> {
  if (registration.active) return registration
  const worker = registration.installing ?? registration.waiting
  if (!worker) return registration
  await new Promise<void>((resolve) => {
    const done = () => {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        worker.removeEventListener('statechange', done)
        resolve()
      }
    }
    worker.addEventListener('statechange', done)
    done()
  })
  return registration
}

/** The push registrations this browser has for a gateway (any device ID). */
export async function pushRegistrations(gatewayId?: string): Promise<ServiceWorkerRegistration[]> {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return []
  const all = await navigator.serviceWorker.getRegistrations().catch(() => [] as ServiceWorkerRegistration[])
  const prefix = new URL(gatewayId ? `/push/${encodeURIComponent(gatewayId)}/` : '/push/', window.location.href).href
  return all.filter((registration) => registration.scope.startsWith(prefix))
}

export const browserPush: PushPlatform = {
  support() {
    if (typeof window === 'undefined') return 'unsupported'
    if (!window.isSecureContext) return 'insecure'
    if (isAppleMobile(navigator.userAgent, navigator.maxTouchPoints) && !isStandalone()) return 'homeScreen'
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
    return 'ready'
  },

  permission() {
    return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  },

  async requestPermission() {
    if (typeof Notification === 'undefined') return 'unsupported'
    return Notification.requestPermission()
  },

  async subscribe(gatewayId, deviceId, key) {
    const scope = pushScope(gatewayId, deviceId)
    const registration = await activated(await navigator.serviceWorker.register('/sw.js', { scope }))
    // A device ID this browser no longer uses for the gateway: its subscription goes with it.
    for (const old of await pushRegistrations(gatewayId)) if (old.scope !== registration.scope) await old.unregister().catch(() => false)
    const bytes = keyBytes(key)
    let subscription = await registration.pushManager.getSubscription()
    if (subscription && !sameBytes(subscription.options.applicationServerKey, bytes)) {
      // Made with the gateway's old key (its vapid.json was deleted): it can't be pushed to any more.
      await subscription.unsubscribe().catch(() => false)
      subscription = null
    }
    subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
    return subscription.toJSON()
  },

  async unsubscribe(gatewayId) {
    for (const registration of await pushRegistrations(gatewayId)) {
      const subscription = await registration.pushManager.getSubscription().catch(() => null)
      await subscription?.unsubscribe().catch(() => false)
      await registration.unregister().catch(() => false)
    }
  },

  deviceName() {
    return typeof navigator === 'undefined' ? 'A browser' : deviceNameFrom(navigator.userAgent, navigator.maxTouchPoints)
  }
}
