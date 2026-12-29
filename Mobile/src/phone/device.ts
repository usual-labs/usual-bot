/**
 * Stands in for `@/lib/desktop` and the server's `desktop.ts`: here it's the phone that dials the
 * gateway, and there's no Mac window around it.
 */
import type { DesktopBridge } from '@shared/desktop'
import type { DesktopMac } from '@shared/desktopMac'

export const desktop = null as DesktopBridge | null
export const desktopMac = null as DesktopMac | null
export const isDesktopExtraWindow = false
export const thisDevice: string = 'this iPhone'
export const linkSource: 'mac' | 'iphone' = 'iphone'
export const newTab = 'in Safari'
export const serverGone = 'Can’t reach your gateway. Check your connection.'
export const isAtMac = (): boolean | null => null
export const desktopTitleBar = { get: () => null, subscribe: () => () => undefined }

/** The language the phone is set to, for hearing and speaking. */
export const deviceLanguage = () => Intl.DateTimeFormat().resolvedOptions().locale
