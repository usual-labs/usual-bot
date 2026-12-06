/**
 * Placeholder for the port of UsualUI/Room/NewRoomSheet.swift. The shell keeps it mounted and opens
 * it from + › New Room…, ⌘K and ⌃⌘N; `onCreated` opens the new room (its contact ID, `room:<id>`).
 */
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function NewRoomDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; onCreated?: (contactId: string) => void }) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="bg-floating shadow-float sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New Room</DialogTitle>
          <DialogDescription>Making rooms is coming soon to Usual Bot for the web.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => props.onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
