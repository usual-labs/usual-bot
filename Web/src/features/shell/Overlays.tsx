/**
 * What shows over the page: Settings, and on the phone's layout a Bot's computer or browser. Each has an
 * address, so Back closes it and a reload keeps it. There they take the whole page, as iPhone's sheets and
 * full-screen covers do.
 */
import { Dialog as DialogPrimitive } from 'radix-ui'
import { X } from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import { IconButton } from '@/components/IconButton'
import { useCountsAsSheet } from '@/components/sheets'
import { useShellNavigation } from '@/features/shell/navigation'
import type { ShellRoute } from '@/features/shell/routes'
import { useShell } from '@/features/shell/ShellContext'
import { ScreenView } from '@/features/screen/ScreenView'
import { SettingsView } from '@/features/settings/SettingsView'
import { cn } from '@/lib/utils'

function Overlay({
  title,
  closeLabel,
  onClose,
  full,
  escapeCloses = true,
  ownCloseButton = false,
  children
}: {
  title: string
  closeLabel: string
  onClose: () => void
  full: boolean
  escapeCloses?: boolean
  /** The content draws its own close button (a Bot's screen, in its bar), so this one would sit on the bar's buttons. */
  ownCloseButton?: boolean
  children: ReactNode
}) {
  const content = useRef<HTMLDivElement>(null)
  useCountsAsSheet()
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        {!full && <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-scrim/80" />}
        <DialogPrimitive.Content
          ref={content}
          aria-describedby={undefined}
          // Focus the overlay, not its close button: a focused button shows its tooltip, and the
          // first Esc would only close that.
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            content.current?.focus()
          }}
          onEscapeKeyDown={(event) => !escapeCloses && event.preventDefault()}
          className={cn(
            'overlay-in fixed z-40 flex flex-col overflow-hidden bg-window outline-none',
            // Full-window, it clears the Mac app's traffic lights as the page does (styles.css).
            full ? 'desktop-lights-below inset-0' : 'top-1/2 left-1/2 h-[min(720px,calc(100%-48px))] w-[min(820px,calc(100%-48px))] -translate-x-1/2 -translate-y-1/2 rounded-card border border-border shadow-float'
          )}
        >
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          <div className="min-h-0 flex-1">{children}</div>
          {!ownCloseButton && (
            <div className="absolute top-[9px] right-2 z-10">
              <IconButton label={closeLabel} icon={X} size={full ? 44 : 36} onClick={onClose} />
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/** Settings and a Bot's screen, when the address has them. */
export function ShellOverlays({ route, gatewayId }: { route: ShellRoute; gatewayId: string | null }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  if (route.kind === 'settings') {
    return (
      <Overlay title="Settings" closeLabel="Close Settings" onClose={() => navigation.closeSettings()} full={shell.isPhone}>
        {/* Settings scrolls its own parts: the Mac's sidebar and page apart, iPhone's list or page. */}
        <div className="h-full">
          <SettingsView />
        </div>
      </Overlay>
    )
  }
  // Wide, it's a tab of the side pane (`useAskedTab`).
  if (shell.isPhone && route.kind === 'chat' && route.screen && gatewayId === route.gatewayId) {
    const kind = route.screen
    return (
      // Esc belongs to the Bot's computer while you use it.
      <Overlay title={kind === 'computer' ? 'Computer' : 'Browser'} closeLabel={kind === 'computer' ? 'Close Computer' : 'Close Browser'} onClose={() => navigation.closeScreen()} full escapeCloses={false} ownCloseButton>
        <ScreenView gatewayId={route.gatewayId} contactId={route.contactId} kind={kind} onClose={() => navigation.closeScreen()} />
      </Overlay>
    )
  }
  return null
}
