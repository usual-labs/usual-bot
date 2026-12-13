/**
 * Where the app's windows may go. A window shows only the app's own page; a link to anything else
 * opens in the default browser. Kept apart from Electron so it can be tested.
 */

/** What to do with an address the page opens or follows. */
export type Destination =
  /** A second app window on the same server: Open in New Window, or a file the page made. */
  | 'appWindow'
  /** The default browser, or Mail. */
  | 'external'
  | 'refuse'

const externalProtocols = new Set(['http:', 'https:', 'mailto:'])

function parse(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

/** Whether `url` is the app's own page, at `origin` (`http://127.0.0.1:<port>`). */
export function isOwn(url: string, origin: string): boolean {
  const parsed = parse(url)
  if (!parsed) return false
  // A file the page made (`URL.createObjectURL`) names the page it came from.
  if (parsed.protocol === 'blob:') return parse(parsed.pathname)?.origin === origin
  return parsed.origin === origin
}

/** `window.open` and links with a target. */
export function destinationOf(url: string, origin: string): Destination {
  if (isOwn(url, origin)) return 'appWindow'
  const parsed = parse(url)
  // `about:blank` too: the page opens a blank tab first only to be allowed one, and copes without it.
  if (!parsed || !externalProtocols.has(parsed.protocol)) return 'refuse'
  return 'external'
}

/** A window about to leave the page: stays for the page's own addresses, else the browser takes it. */
export function navigationOf(url: string, origin: string): 'stay' | 'external' | 'refuse' {
  if (isOwn(url, origin)) return 'stay'
  return destinationOf(url, origin) === 'external' ? 'external' : 'refuse'
}

/** What the page may ask of the app. Media is the microphone and, for Scan, the camera. */
const pagePermissions = new Set(['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'display-capture'])

export function permits(permission: string, requestingUrl: string, origin: string): boolean {
  return pagePermissions.has(permission) && isOwn(requestingUrl, origin)
}
