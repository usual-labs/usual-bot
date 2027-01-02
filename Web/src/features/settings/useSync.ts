/** Whether a setting is the same on all your devices, and the choice, as a menu both apps show. `null` without a gateway to sync through. */
import { Monitor, MonitorSmartphone } from 'lucide-react'
import { type MenuEntry, separator } from '@/components/menu'
import { thisDevice } from '@/lib/desktop'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { type Synced, syncedOf, syncUnavailable } from '@/model/settings/Synced'
import { type SyncedId, syncedSettings, syncedWords } from '@/model/settings/syncedList'

export function useSynced(): { synced: Synced; unavailable: string | null } | null {
  const gateway = useActiveGateway()
  useModel(gateway?.plugin)
  const synced = useModel(gateway && syncedOf(gateway))
  return gateway && synced && { synced, unavailable: syncUnavailable(gateway, synced) }
}

export function useSync(id: SyncedId | undefined): { isSynced: boolean; entries: MenuEntry[] } | null {
  const found = useSynced()
  if (!found || !id) return null
  const { synced, unavailable } = found
  const isSynced = synced.isSynced(id)
  const note = unavailable ?? syncedSettings.find((setting) => setting.id === id)?.note
  return {
    isSynced,
    entries: [
      { kind: 'item', label: syncedWords.here(thisDevice), icon: Monitor, checked: !isSynced, onSelect: () => synced.choose([id], false) },
      { kind: 'item', label: syncedWords.everywhere, icon: MonitorSmartphone, checked: isSynced, disabled: unavailable !== null, onSelect: () => synced.choose([id], true) },
      ...(note ? [separator, { kind: 'note', label: note } as const] : [])
    ]
  }
}
