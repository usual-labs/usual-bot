/** Settings › General › Synced settings: every setting that can be the same on all your devices, in one list. */
import { useSynced } from '@/features/settings/useSync'
import { syncedWords } from '@/model/settings/syncedList'
import { type Page, usePages } from '../kit/pages'
import { Group, Note, PageScroll, Row, Toggle } from '../kit/rows'

const syncedPage: Page = { title: syncedWords.title, name: 'synced', render: () => <SyncedPage /> }

/** The row in General that opens it. */
export function SyncedRow() {
  const { push } = usePages()
  const found = useSynced()
  if (!found) return null
  return (
    <Group title={syncedWords.section}>
      <Row label={syncedWords.title} value={found.synced.count || syncedWords.none} opens onPress={() => push(syncedPage)} />
    </Group>
  )
}

function SyncedPage() {
  const found = useSynced()
  if (!found) return null
  const { synced, unavailable } = found
  const { settings, count } = synced
  const all = settings.map(({ id }) => id)
  const isOff = unavailable !== null
  return (
    <PageScroll>
      <Group title={syncedWords.heading}>
        {unavailable && <Note>{unavailable}</Note>}
        {settings.map(({ id, label, note }) => (
          <Toggle key={id} label={label} detail={note} isOn={synced.isSynced(id)} disabled={isOff} onChange={(on) => synced.choose([id], on)} />
        ))}
      </Group>
      <Group>
        <Row label={syncedWords.syncAll} tone="accent" disabled={isOff || count === all.length} onPress={() => synced.choose(all, true)} />
        <Row label={syncedWords.syncNone} tone="accent" disabled={isOff || count === 0} onPress={() => synced.choose(all, false)} />
      </Group>
    </PageScroll>
  )
}
