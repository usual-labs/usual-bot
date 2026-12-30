/** What a Bot's routines did to its artifacts: a grey line each, between two messages. A click opens the artifact. */
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { artifactIcon } from '@/features/artifacts/artifactIcons'
import { useShellNavigation } from '@/features/shell/navigation'
import type { WindowRows } from '@/model/chat/transcriptWindow'
import type { Artifact } from '@/model/artifacts/artifact'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import { type RunLine, runLines } from '@/model/artifacts/shown'
import { runWords } from '@/model/artifacts/words'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { artifactTab } from '@/model/pane/tabs'

const none: readonly Artifact[] = []

/** The lines of `bot`'s chat, by the index of the item each follows; none with no `bot`. `rows`: which items have a row. */
export function useRunLines(gateway: GatewayModel, bot: Contact | null, items: readonly TranscriptItem[], rows: WindowRows): ReadonlyMap<number, readonly RunLine[]> {
  const artifacts = bot && artifactsOf(gateway).of(profileOf(bot))
  // Its list alone: the chat isn't drawn again for each change to an artifact's data.
  const list = useSyncExternalStore(artifacts?.subscribe ?? never, () => artifacts?.list ?? none)
  useEffect(() => artifacts?.watch(), [artifacts])
  return useMemo(() => runLines(items, list, (_, index) => rows.shown?.(index) ?? true), [items, list, rows])
}

const never = () => () => undefined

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
