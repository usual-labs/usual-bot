/**
 * The installable app (the web's own; the Mac and iPhone are apps already): the service worker at
 * `/` (public/sw.js), the browser's install prompt where it offers one, and starting without a
 * network. The worker keeps the page and its files; this keeps what the server last said about
 * the gateways, so a page opened while the server can't be reached still shows the offline copy
 * of your chats (IndexedDB) and reconnects once it can.
 */
import type { AppInfo } from '@shared/api'
import { api, ApiFailure } from '@/api'
import { local } from '@/lib/storage'
import { GatewayStore } from '@/model/gateway/store'
import { isAppleMobile, isStandalone } from '@/model/notifications/platform'
import { Observable } from '@/model/observable'

const appInfoKey = 'appInfo'

/** Registers the app's service worker. Browsers allow it only in a secure context (https or localhost). */
export function registerServiceWorker() {
  if (typeof window === 'undefined' || !window.isSecureContext || !('serviceWorker' in navigator)) return
  // After the page's own loading, so the worker's first fetches don't compete with it.
  const register = () => void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error: unknown) => console.info('[usual-bot] The service worker didn’t register', error))
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

/** What the server says about this deployment, or the last answer kept here when it can't be reached. */
export async function loadAppInfo(read: () => Promise<AppInfo> = api.app): Promise<AppInfo> {
  try {
    const info = await read()
    rememberAppInfo(info)
    return info
  } catch (error) {
    const kept = error instanceof ApiFailure && error.status === 0 ? rememberedAppInfo() : null
    if (kept) return kept
    throw error
  }
}

/** Keeps the gateways (names and addresses, no sign-ins: the server keeps those) for starting offline. */
export function rememberAppInfo(info: AppInfo) {
  // Locked sign-ins list no gateways; the ones remembered stay for when they open again.
  if (info.demo || info.locked) return
  local.setJSON(appInfoKey, { ...info, update: undefined })
}

export function rememberedAppInfo(): AppInfo | null {
  const kept = local.getJSON<AppInfo | null>(appInfoKey, null)
  return kept && Array.isArray(kept.gateways) && kept.build ? kept : null
}

// A gateway signed out leaves the kept list too.
GatewayStore.onWipe((gatewayId) => {
  const kept = rememberedAppInfo()
  if (kept?.gateways.some((gateway) => gateway.id === gatewayId)) local.setJSON(appInfoKey, { ...kept, gateways: kept.gateways.filter((gateway) => gateway.id !== gatewayId) })
})

/** Chrome's and Edge's `beforeinstallprompt`, which isn't in TypeScript's DOM types. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** Whether, and how, this browser can install Usual Bot as an app. */
export class InstallPrompt extends Observable {
  private event: InstallPromptEvent | null = null
  installed = isStandalone()

  constructor() {
    super()
    if (typeof window === 'undefined') return
    window.addEventListener('beforeinstallprompt', (event) => {
      // Shown from Settings when you choose, not as the browser's own bar.
      event.preventDefault()
      this.event = event as InstallPromptEvent
      this.changed()
    })
    window.addEventListener('appinstalled', () => {
      this.event = null
      this.installed = true
      this.changed()
    })
  }

  /** The browser offers to install it (Chrome, Edge and others on desktop and Android). */
  get canPrompt(): boolean {
    return this.event !== null
  }

  /** Safari on iPhone and iPad installs only through Share › Add to Home Screen. */
  get needsHomeScreen(): boolean {
    return !this.installed && typeof navigator !== 'undefined' && isAppleMobile(navigator.userAgent, navigator.maxTouchPoints)
  }

  async install(): Promise<boolean> {
    const event = this.event
    if (!event) return false
    await event.prompt()
    const { outcome } = await event.userChoice
    this.event = null
    this.changed()
    return outcome === 'accepted'
  }
}

export const installPrompt = new InstallPrompt()
