/** A file's name from the page as one that stays in its folder: no path, no leading dot, and never empty. */
export function fileNameFrom(raw: unknown): string {
  const name = typeof raw === 'string' ? (raw.split(/[\\/:]/).pop() ?? '') : ''
  // eslint-disable-next-line no-control-regex
  const plain = name.replace(/[\u0000-\u001f\u007f]/g, '').replace(/^\.+/, '').trim()
  return plain === '' ? 'File' : plain.slice(-200)
}

/** The bytes the page sent, or null when they aren't any. */
export function bytesFrom(raw: unknown): Uint8Array | null {
  return raw instanceof Uint8Array && raw.byteLength > 0 ? raw : null
}

/** A web address the page asked to share, or null for anything else. */
export function webAddressFrom(raw: unknown): string | null {
  if (typeof raw !== 'string' || !URL.canParse(raw)) return null
  const url = new URL(raw)
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
}

/** What a browser writes on a file it downloads, as `com.apple.quarantine`: flags, when in hex, and which app. */
export function quarantineMark(now: number): string {
  return `0081;${Math.floor(now / 1000).toString(16)};Usual Bot;`
}
