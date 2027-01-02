/** Settings › General › Synced settings: every setting that can be the same on all your devices, in one list. */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { SettingsActions, SettingsNote, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { useSynced } from '@/features/settings/useSync'
import { syncedWords } from '@/model/settings/syncedList'

/** The row in General that opens it. */
export function SyncedSettingsSection({ open }: { open: () => void }) {
  const found = useSynced()
  if (!found) return null
  return (
    <SettingsSection title={syncedWords.section}>
      <button type="button" onClick={open} className="flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2 text-left text-[13px] text-ink outline-none hover-fill focus-visible:bg-selection">
        <span className="min-w-0 flex-1">{syncedWords.title}</span>
        <span className="text-secondary-ink tabular-nums">{found.synced.count || syncedWords.none}</span>
        <ChevronRight aria-hidden="true" className="size-4 text-secondary-ink" />
      </button>
    </SettingsSection>
  )
}

export function SyncedSettings({ back }: { back: () => void }) {
  const found = useSynced()
  // The button that opened it is gone: the way back has the keys.
  useEffect(() => document.getElementById('synced-back')?.focus(), [])
  if (!found) return null
  const { synced, unavailable } = found
  const { settings, count } = synced
  const all = settings.map(({ id }) => id)
  return (
    <div className="flex flex-col gap-4">
      <Button id="synced-back" type="button" variant="ghost" size="sm" className="self-start" onClick={back}>
        <ChevronLeft aria-hidden="true" />
        General
      </Button>
      <SettingsSection title={syncedWords.title} heading={syncedWords.heading}>
        {unavailable && <SettingsNote role="status">{unavailable}</SettingsNote>}
        {settings.map(({ id, label, note }) => (
          <SettingsToggle key={id} label={label} note={note} checked={synced.isSynced(id)} disabled={unavailable !== null} onChange={(on) => synced.choose([id], on)} />
        ))}
        <SettingsActions>
          <Button type="button" variant="outline" size="sm" disabled={unavailable !== null || count === all.length} onClick={() => synced.choose(all, true)}>
            {syncedWords.syncAll}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={unavailable !== null || count === 0} onClick={() => synced.choose(all, false)}>
            {syncedWords.syncNone}
          </Button>
        </SettingsActions>
      </SettingsSection>
    </div>
  )
}
