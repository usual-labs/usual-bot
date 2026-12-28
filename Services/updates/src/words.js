/** Safe in the page's HTML, between tags or in an attribute. */
export const text = (words) => String(words).replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`)

/** "28 Dec, 14:05" where the person looking is. */
export function clock(timeZone) {
  const write = (zone) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone })
  let format
  try {
    format = write(timeZone ?? 'UTC')
  } catch {
    format = write('UTC')
  }
  return (at) => format.format(new Date(at))
}
