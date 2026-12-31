/** What a Bot's routines did to its artifacts: a grey line each, between two messages. A click opens the artifact. */
import { useMemo } from 'react'
import { artifactIcon } from '@/features/artifacts/artifactIcons'
import { useArtifactList } from '@/features/artifacts/useArtifactsOf'
import { useShellNavigation } from '@/features/shell/navigation'
import type { WindowRows } from '@/model/chat/transcriptWindow'
import { type RunLine, runLines } from '@/model/artifacts/shown'
import { runWords } from '@/model/artifacts/words'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { artifactTab } from '@/model/pane/tabs'

/** The lines of `bot`'s chat, by the index of the item each follows; none with no `bot`. `rows`: which items have a row. */
export function useRunLines(gateway: GatewayModel, bot: Contact | null, items: readonly TranscriptItem[], rows: WindowRows): ReadonlyMap<number, readonly RunLine[]> {
  const list = useArtifactList(gateway, bot)
  return useMemo(() => runLines(items, list, (_, index) => rows.shown?.(index) ?? true), [items, list, rows])
}

export function RunLines({ lines }: { lines: readonly RunLine[] | undefined }) {
  const navigation = useShellNavigation()
  return lines?.map(({ id, at, routine, name, icon }) => {
    const Icon = artifactIcon[icon]
    const words = runWords(routine, name)
    return (
      <div key={id} className="flex pt-3">
        <button
          type="button"
          title={new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
          onClick={() => navigation.openTab(artifactTab(id))}
          className="-mx-1.5 flex min-w-0 items-center gap-2 rounded-[8px] px-1.5 py-0.5 text-left text-[12.5px] text-secondary-ink outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Icon aria-hidden="true" className="size-[15px] shrink-0" strokeWidth={1.75} />
          <span className="min-w-0 truncate">
            {words.before}
            <span className="font-medium text-ink">{words.name}</span>
          </span>
        </button>
      </div>
    )
  })
}
