/**
 * Port of `FindingNotice` in UsualUI/Contacts/MessageResults.swift: over the chat while search
 * opens a message the gateway found, finding it or why it can't. The shell mounts it over each open
 * chat; opening another chat stops the search, as the Mac's does.
 */
import { LoaderCircle, X } from 'lucide-react'
import { useEffect } from 'react'
import { IconButton } from '@/components/IconButton'
import { useModel } from '@/model/observable'
import { useGateway } from '@/model/react'
import { messageSearcher } from '@/model/search/MessageSearcher'

export function FindingNotice({ gatewayId, contactId }: { gatewayId: string; contactId: string }) {
  const gateway = useGateway(gatewayId)
  const finder = gateway ? messageSearcher(gateway).finder : null
  useModel(finder)

  // Another chat opened, or this one closed: stop looking for a message in it.
  useEffect(
    () => () => {
      if (finder?.contactId === contactId) finder.stop()
    },
    [finder, contactId]
  )

  if (!finder || finder.contactId !== contactId || !finder.state) return null
  const state = finder.state
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-center px-5">
      <div
        role="status"
        className="overlay-in pointer-events-auto flex min-h-10 max-w-full items-center gap-2 rounded-full bg-floating py-2 pr-2 pl-3.5 text-[13px] text-ink shadow-float"
      >
        {state.kind === 'finding' ? (
          <>
            <LoaderCircle className="size-3.5 shrink-0 animate-spin text-secondary-ink" aria-hidden="true" />
            <span className="pr-1.5">Loading the chat to find the message…</span>
          </>
        ) : (
          <>
            <span>{state.reason}</span>
            <IconButton label="Dismiss" icon={X} size={28} look="plain" onClick={() => finder.stop()} />
          </>
        )}
      </div>
    </div>
  )
}
