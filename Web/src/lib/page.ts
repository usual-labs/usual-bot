/**
 * What the chat logic asks of the page it runs in: is it showing, are you at it, has it a network.
 * The iPhone app has no page and answers the same from iOS (`Mobile/src/phone/page.ts`), so the
 * logic in `src/model` and `src/gateway` asks here rather than reading `document` or `navigator`.
 */
const hasDocument = typeof document !== 'undefined'
const hasWindow = typeof window !== 'undefined'

type Off = () => void

function listen(target: () => EventTarget, names: string[], listener: () => void): Off {
  if (!hasDocument) return () => undefined
  for (const name of names) target().addEventListener(name, listener)
  return () => {
    for (const name of names) target().removeEventListener(name, listener)
  }
}

export const page = {
  /** The tab is showing. */
  get isVisible(): boolean {
    return hasDocument ? document.visibilityState === 'visible' : true
  },
  /** It's showing and has the keyboard. */
  get isFocused(): boolean {
    return hasDocument ? document.visibilityState === 'visible' && document.hasFocus() : true
  },
  /** A window can show while you're in another app, so showing isn't reading. */
  showsBehindApps: true,
  /** The browser says it has a network. */
  get hasNetwork(): boolean {
    return hasWindow ? navigator.onLine : true
  },
  /** Which kind of network that is, where it's told: a browser only says when it has one. */
  networkKind: null as string | null,
  /** How the page itself was reached, for whether what you type can be read on its way; `null` outside a browser. */
  get reached(): { isSecureContext: boolean; origin: string } | null {
    return hasWindow ? { isSecureContext: window.isSecureContext, origin: window.location.origin } : null
  },
  onVisibility: (listener: () => void): Off => listen(() => document, ['visibilitychange'], listener),
  onFocus: (listener: () => void): Off => listen(() => window, ['focus', 'blur'], listener),
  onNetwork: (listener: () => void): Off => listen(() => window, ['online', 'offline'], listener),
  /** The page is going away: the last moment to save. */
  onLeaving: (listener: () => void): Off => listen(() => window, ['pagehide'], listener)
}
