/**
 * Stands in for `@/lib/desktop` and the server's `desktop.ts`: here it's the phone that dials the
 * gateway, and there's no Mac window around it.
 */
export const desktop = null
export const isDesktop = false
export const thisDevice: string | null = 'this iPhone'
export const newTab = 'in Safari'
export const serverGone = 'Can’t reach your gateway. Check your connection.'
export const desktopTitleBar = { get: () => null, subscribe: () => () => undefined }
