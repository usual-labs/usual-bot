/**
 * Port of HermesKit/Roster/BotName.swift.
 *
 * The name you give a new Bot, and the Hermes profile name made from it. Hermes takes only
 * `^[a-z0-9][a-z0-9_-]{0,63}$` (`hermes_constants.PROFILE_ID_RE`), so, as in the official app,
 * "Throwaway Test" becomes `throwaway-test` and the name you typed is kept as the Bot's title.
 */

/** Names Hermes refuses for a profile (`hermes_cli.profiles._RESERVED_NAMES`). */
const reserved = new Set(['hermes', 'default', 'test', 'tmp', 'root', 'sudo'])
const longest = 64

export interface BotName {
  /** The name as typed, trimmed: what the app shows. */
  title: string
  /** The profile name: the Bot's ID on the gateway, which never changes after this. */
  profile: string
}

export function botName(typed: string): BotName {
  const title = typed.trim()
  return { title, profile: botSlug(title) }
}

/**
 * Why this name can't make a Bot yet, in words for the form; `null` when it can. `taken` are the
 * profile names already on the gateway.
 */
export function botNameProblem(name: BotName, taken: Set<string>): string | null {
  if (name.title === '') return 'Give your Bot a name.'
  if (name.profile === '') return 'Use at least one letter or number in the name.'
  if (reserved.has(name.profile)) return `Hermes keeps the name “${name.profile}” for itself. Try another name.`
  if (taken.has(name.profile)) return `There's already a Bot called “${name.profile}” on this gateway. Try another name.`
  return null
}

/**
 * The official app's `slugifyProfileName`: accented letters fold to their base letter, any other
 * letter or digit becomes a `u<hex>` token (`小助手` → `u5c0f-u52a9-u624b`), everything else becomes
 * a dash, and a name too long is cut at a dash so no token is split.
 */
export function botSlug(name: string): string {
  let folded = ''
  for (const character of name.normalize('NFC')) {
    if (!/[\p{L}\p{N}]/u.test(character)) {
      folded += character
      continue
    }
    const base = [...character.normalize('NFKD')].filter((scalar) => !/[\p{Diacritic}\p{Mn}]/u.test(scalar))
    if (base.length > 0 && base.every((scalar) => /^[A-Za-z0-9]$/.test(scalar))) {
      folded += base.join('')
    } else {
      const hex = [...character].map((scalar) => scalar.codePointAt(0)!.toString(16)).join('-u')
      folded += `-u${hex}-`
    }
  }
  let slug = ''
  for (const scalar of folded.toLowerCase()) {
    if (/^[a-z0-9_]$/.test(scalar)) slug += scalar
    else if (!slug.endsWith('-')) slug += '-'
  }
  slug = slug.replace(/^[-_]+/, '').replace(/-+$/, '')
  if (slug.length <= longest) return slug
  const cut = slug.slice(0, longest)
  const boundary = slug[longest] === '-' ? cut.length : cut.lastIndexOf('-') >= 0 ? cut.lastIndexOf('-') : cut.length
  return cut.slice(0, boundary).replace(/-+$/, '')
}
