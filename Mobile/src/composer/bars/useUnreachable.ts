import { useSyncExternalStore } from 'react'
import { useConnectionNoticed } from '@/features/composer/ConnectionNotice'
import type { LinkState } from '@/gateway/linkStatus'
import { page } from '../../phone/page'

/** When you came back to the app; `null` while you're away. */
let backSince: number | null = page.isVisible ? 0 : null
page.onVisibility(() => (backSince = page.isVisible ? Date.now() : null))

/**
 * Whether to say the gateway is out of reach. iOS cuts the connection whenever you leave the app, so
 * only the time you've been here counts: said on coming back, it was gone again a moment later, and
 * the chat had moved up and down for it.
 */
export function useUnreachable(state: LinkState): boolean {
  return useConnectionNoticed(state, useSyncExternalStore(page.onVisibility, () => backSince))
}
