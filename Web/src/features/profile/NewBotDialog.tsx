/**
 * New Bot, as the shell opens it (+ › New Bot…, ⌘K, ⌃⌘N); `onCreated` opens the new Bot's chat.
 * The sheet itself is NewBot.tsx's.
 */
import { useEffect } from 'react'
import { NewBotSheet } from '@/features/profile/NewBot'
import { botBackups } from '@/model/bots/backups'
import { useActiveGateway } from '@/model/react'

export function NewBotDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; onCreated?: (contactId: string) => void }) {
  useBackupsKnownEarly()
  return <NewBotSheet open={props.open} onOpenChange={props.onOpenChange} onCreated={props.onCreated} />
}

/**
 * Asks whether the gateway can restore Bots once it's connected, not when the sheet opens: the
 * answer adds "Restore from a Backup…", which arriving after the sheet showed moved it all down.
 */
function useBackupsKnownEarly() {
  const gateway = useActiveGateway()
  const online = gateway?.linkState.kind === 'online'
  useEffect(() => {
    if (gateway && online) void botBackups(gateway).check()
  }, [gateway, online])
}
