import { Check, LoaderCircle, TriangleAlert, X } from 'lucide-react'
import { type CSSProperties, useLayoutEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { Toaster as Sonner, type ToasterProps, useSonner } from 'sonner'
import { besideName, type PopupPlace } from '@/components/ui/popupPlace'
import { useLabs } from '@/model/settings/labs'
import { useResolvedAppearance } from '@/theme/appearance'
import './sonner.css'

/**
 * What the app says in passing, in the look Settings › Labs has: cards at the top right, under the
 * chat's bar, where macOS shows its banners; or a pill in the bar itself. Not at the bottom: there
 * they covered Send and Stop. A Bot's alert draws its own inside (`ChatPopup`).
 */
function Toaster(props: ToasterProps) {
  const theme = useResolvedAppearance()
  const isPill = useLabs().popupLook === 'pill'
  const place = usePillPlace(isPill)
  const fill = isPill ? 'primary' : 'popover'
  return (
    <Sonner
      theme={theme}
      position={isPill ? 'top-center' : 'top-right'}
      offset={isPill ? { top: place.top } : { top: 62, right: 16 }}
      mobileOffset={isPill ? { top: place.top, left: 12, right: 12 } : { top: 66, left: 12, right: 12 }}
      // One under another: in a pile, a small one in front left the edges of a wide one showing.
      expand
      gap={8}
      closeButton
      className={isPill ? 'popups popups-pill' : 'popups popups-card'}
      icons={{
        error: <TriangleAlert className="size-4" />,
        success: <Check className="size-4" />,
        loading: <LoaderCircle className="size-4 animate-spin" />,
        close: <X className="size-3" />
      }}
      toastOptions={{ unstyled: true, closeButtonAriaLabel: 'Close', classNames: { closeButton: 'popup-close' } }}
      style={
        {
          '--normal-bg': `var(--${fill})`,
          '--normal-bg-hover': `var(--${fill})`,
          '--normal-text': `var(--${fill}-foreground)`,
          '--normal-border': isPill ? 'transparent' : 'var(--border)',
          '--normal-border-hover': isPill ? 'transparent' : 'var(--border)',
          ...(isPill ? { left: place.left, width: place.width, transform: 'none' } : {})
        } as CSSProperties
      }
      {...props}
    />
  )
}

/** Where the pill goes, looked up while one shows: the bar's buttons and the panes beside it come and go. */
function usePillPlace(isPill: boolean): PopupPlace {
  const isShown = useSonner().toasts.length > 0 && isPill
  const { pathname } = useLocation()
  const [place, setPlace] = useState<PopupPlace>({ left: 12, width: 0, top: 62 })
  useLayoutEffect(() => {
    if (!isShown) return
    const bar = document.querySelector<HTMLElement>('.chat-header-column')
    const look = () => setPlace(besideName(bar))
    look()
    const watch = new ResizeObserver(look)
    for (const part of [document.body, ...(bar ? [bar, ...bar.children] : [])]) watch.observe(part)
    return () => watch.disconnect()
  }, [isShown, pathname])
  return place
}

export { Toaster }
