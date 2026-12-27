/**
 * What X's embedded posts read (its embed script, and react-tweet after it), with no sign-in. Not a
 * documented API: if X changes it, a link to a post shows only in the reply's words.
 */
export function xPostAddress(id: string, language: string): string {
  return `https://cdn.syndication.twimg.com/tweet-result?id=${encodeURIComponent(id)}&lang=${encodeURIComponent(language)}&token=${xPostToken(id)}`
}

/** The `token` the embed script sends with a post's ID: the ID ÷ 10¹⁵ × π in base 36, without its zeros or point. X answers some posts only with one, whatever its value, today. */
function xPostToken(id: string): string {
  const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')
  return token === '' ? '0' : token
}

/** The address of one of X's own pictures, or `null` for anything else. */
export function xPictureAddress(text: string | undefined): string | null {
  try {
    const url = new URL(text ?? '')
    const known = url.protocol === 'https:' && (url.hostname === 'pbs.twimg.com' || url.hostname === 'abs.twimg.com') && !url.port && !url.username
    return known ? url.href : null
  } catch {
    return null
  }
}
