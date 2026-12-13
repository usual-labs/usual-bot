/**
 * Port of UsualUI/Contacts/UpdateBanner.swift: a newer image is out, below the chat list, until you
 * say Later (for that build). And the web's own: this tab is older than the server it talks to.
 * Neither reloads by itself.
 */
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/IconButton'
import { updateGuideURL, updateTitle, type UpdateWatch } from '@/features/shell/updates'
import { useModel } from '@/model/observable'
import { cn } from '@/lib/utils'
import { isDesktop } from '@/lib/desktop'

export function UpdateNotices({ watch, compact = false, className }: { watch: UpdateWatch; compact?: boolean; className?: string }) {
  useModel(watch)
  // Usual Bot Desktop's page and server come from one build, and a new image doesn't update it.
  if (isDesktop) return null
  const update = watch.update
  if (compact) {
    // The rail has no room for words; Reload is the one that matters there.
    return watch.isStale ? (
      <IconButton label="Reload to use the new version" icon={RefreshCw} onClick={() => window.location.reload()} badge={<span className="absolute top-1 right-1 size-2 rounded-full bg-new-line" />} />
    ) : null
  }
  if (!watch.isStale && !update) return null
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {watch.isStale && (
        <section aria-label="New version" className="flex flex-col gap-2 rounded-[16px] bg-floating p-3 text-[13px] shadow-float">
          <p className="font-semibold text-ink">Reload to use the new version</p>
          <p className="text-secondary-ink">The Usual Bot server was updated since this page opened.</p>
          <div>
            <Button size="sm" onClick={() => window.location.reload()}>
              Reload
            </Button>
          </div>
        </section>
      )}
      {update && (
        <section aria-label="Update available" className="flex flex-col gap-2 rounded-[16px] bg-floating p-3 text-[13px] shadow-float">
          <p className="font-semibold text-ink">{updateTitle(update, watch.latest.build.version)}</p>
          <div className="flex gap-2">
            <Button size="sm" asChild>
              <a href={updateGuideURL} target="_blank" rel="noreferrer">
                How to update
              </a>
            </Button>
            <Button size="sm" variant="secondary" onClick={() => watch.putOff()}>
              Later
            </Button>
          </div>
        </section>
      )}
    </div>
  )
}
