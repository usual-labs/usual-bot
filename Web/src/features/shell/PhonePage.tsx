/** A Bot's profile or a room's details on the phone's layout: a page of its own over the chat, with Back, as iPhone pushes the profile. */
import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButton } from '@/components/IconButton'

/** `bare` leaves the bar to the content, for one that has pages of its own (a Bot's profile), so the page shows one Back, not two. */
export function PhonePage({ label, backLabel, onBack, bare = false, children }: { label: string; backLabel: string; onBack: () => void; bare?: boolean; children: ReactNode }) {
  return (
    <section aria-label={label} className="push-in absolute inset-0 z-20 flex flex-col bg-window">
      {!bare && (
        <header className="flex h-[60px] shrink-0 items-center px-3">
          <IconButton label={backLabel} icon={ChevronLeft} size={44} onClick={onBack} />
        </header>
      )}
      <div className={bare ? 'flex min-h-0 flex-1 flex-col' : 'min-h-0 flex-1 overflow-y-auto thin-scroll'}>{children}</div>
    </section>
  )
}
