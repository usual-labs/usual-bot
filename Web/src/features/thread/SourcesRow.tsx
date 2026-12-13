/**
 * Port of UsualUI/Thread/SourcesRow.swift: the pages behind a reply, what its turn's searches found
 * and the pages it read (`replySources`), as a row of cards under it with each one's title and site.
 * A card shows what the Bot read there and opens the page. Chats only: a room's transcript holds
 * members' replies, not their tool steps.
 */
import { Globe } from 'lucide-react'
import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { safeLink } from '@/features/thread/MessageText'
import { shownTitle, sourceSite, type WebSource } from '@/model/chat/webSources'

export function SourcesRow({ sources }: { sources: readonly WebSource[] }) {
  return (
    <section aria-label="Sources" className="flex max-w-full min-w-0 flex-col gap-1.5">
      <h3 className="text-[12px] font-semibold text-secondary-ink">Sources</h3>
      <div className="thin-scroll flex gap-2 overflow-x-auto py-px">
        {sources.map((source) => (
          <SourceCard key={source.url} source={source} />
        ))}
      </div>
    </section>
  )
}

function SourceCard({ source }: { source: WebSource }) {
  const [open, setOpen] = useState(false)
  const title = shownTitle(source)
  const site = sourceSite(source.url)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`${title}, ${site}`}
        aria-description="Shows what the Bot read there"
        className="flex w-[180px] shrink-0 cursor-pointer flex-col gap-1 rounded-[10px] border border-border bg-code-fill p-2.5 text-left outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="line-clamp-2 min-h-[2lh] text-[12.5px] leading-snug font-medium text-ink">{title}</span>
        <span className="flex min-w-0 items-center gap-1 text-[11px] text-secondary-ink">
          <Globe className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{site}</span>
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-3 bg-floating p-4 shadow-float">
        <SourceDetail source={source} close={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}

/** A source up close: its title and address, the passage the Bot read, and a way to the page. */
function SourceDetail({ source, close }: { source: WebSource; close: () => void }) {
  const link = safeLink(source.url)
  return (
    <>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[15px] font-semibold text-ink">{shownTitle(source)}</span>
        <span className="line-clamp-2 text-[12px] break-all text-secondary-ink select-text">{source.url}</span>
      </div>
      <div className="thin-scroll max-h-[280px] overflow-y-auto text-[13.5px] whitespace-pre-wrap">
        {source.excerpt ? (
          <p className="text-ink select-text">{source.excerpt}</p>
        ) : (
          <p className="text-secondary-ink">The gateway didn’t send what the Bot read here. Open the page to see it.</p>
        )}
      </div>
      <div className="flex items-center justify-between">
        <button type="button" onClick={close} className="cursor-pointer rounded-md border border-border px-3 py-1 text-[13px] text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50">
          Close
        </button>
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer" onClick={close} className="rounded-md bg-primary px-3 py-1 text-[13px] font-medium text-primary-foreground outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/50">
            Open Page
          </a>
        )}
      </div>
    </>
  )
}
