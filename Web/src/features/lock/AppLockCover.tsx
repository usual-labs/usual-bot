/**
 * Port of UsualUI/AppLockCover.swift and App/macOS/LockedSheets.swift: what shows instead of the app
 * while it's locked, the app's mark and Unlock, over every sheet and menu. The page keeps running
 * beneath, so a voice call or a reply carries on, but takes no clicks or typing.
 */
import hermesMark from '@artwork/hermes-mark.png'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { appLock } from '@/lib/appLock'
import { useModel } from '@/model/observable'

const noPassword = 'This Mac has no login password, so Unlock doesn’t ask.'

export function AppLockCover() {
  const { state } = useModel(appLock)
  if (!state?.isLocked) return null
  return <Cover canAsk={state.canAsk} isAsking={state.isAsking} />
}

function Cover({ canAsk, isAsking }: { canAsk: boolean; isAsking: boolean }) {
  const cover = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const own = cover.current
    if (!own) return
    // Everything else on the page, and what opens on it meanwhile, takes no clicks, keys or VoiceOver.
    const held = new Set<Element>()
    const hold = () => {
      for (const element of document.body.children) {
        if (element === own || held.has(element) || element.hasAttribute('inert')) continue
        element.setAttribute('inert', '')
        held.add(element)
      }
    }
    hold()
    const watching = new MutationObserver(hold)
    watching.observe(document.body, { childList: true })
    // The app's own shortcuts and a sheet's Esc listen on the page as a whole: they hear nothing either.
    const quiet = (event: KeyboardEvent) => event.stopImmediatePropagation()
    window.addEventListener('keydown', quiet, true)
    window.addEventListener('keyup', quiet, true)
    window.getSelection()?.removeAllRanges()
    own.querySelector('button')?.focus()
    return () => {
      watching.disconnect()
      window.removeEventListener('keydown', quiet, true)
      window.removeEventListener('keyup', quiet, true)
      for (const element of held) element.removeAttribute('inert')
    }
  }, [])
  return createPortal(
    // Above every sheet, menu, tooltip and notice.
    <div ref={cover} role="dialog" aria-modal="true" aria-label="Usual Bot is locked" className="desktop-drag pointer-events-auto fixed inset-0 z-[2147483647] flex flex-col items-center justify-center gap-7 bg-window p-4">
      <img src={hermesMark} alt="" className="size-[120px] rounded-full bg-artwork-fill p-4 shadow-float" draggable={false} />
      <Button size="lg" disabled={isAsking} aria-description={canAsk ? undefined : noPassword} onClick={() => appLock.unlock()}>
        Unlock
      </Button>
      {!canAsk && <p className="max-w-80 text-center text-[13px] text-secondary-ink">{noPassword}</p>}
    </div>,
    document.body
  )
}
