/**
 * Placeholder for the port of UsualUI/Profile/NewBotSheet.swift. The shell keeps it mounted and
 * opens it from + › New Bot…, ⌘K and ⌃⌘N; `onCreated` opens the new Bot's chat.
 */
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function NewBotDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; onCreated?: (contactId: string) => void }) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="bg-floating shadow-float sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New Bot</DialogTitle>
          <DialogDescription>Making Bots is coming soon to Usual Bot for the web.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => props.onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
