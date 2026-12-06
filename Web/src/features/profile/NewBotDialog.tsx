/**
 * New Bot, as the shell opens it (+ › New Bot…, ⌘K, ⌃⌘N); `onCreated` opens the new Bot's chat.
 * The sheet itself is NewBot.tsx's.
 */
import { NewBotSheet } from '@/features/profile/NewBot'

export function NewBotDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; onCreated?: (contactId: string) => void }) {
  return <NewBotSheet open={props.open} onOpenChange={props.onOpenChange} onCreated={props.onCreated} />
}
