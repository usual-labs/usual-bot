/**
 * Port of `PastedTextTile` and `PastedTextSheet` in UsualUI/Thread/PastedText.swift.
 *
 * A paste waiting in the box: its first line and size. It opens to read or change the text, or to
 * put it back in the message.
 */
import { AlignLeft, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { Attachment } from '@/model/chat/attachment'
import { pasteSummary } from '@/model/chat/pastedText'

/** The pasted file's text, read once it's there. */
function usePastedText(attachment: Attachment): string | null {
  const [read, setRead] = useState<{ data: Blob; text: string } | null>(null)
  useEffect(() => {
    let current = true
    void attachment.data.text().then((text) => {
      if (current) setRead({ data: attachment.data, text })
    })
    return () => {
      current = false
    }
  }, [attachment.data])
  return read?.data === attachment.data ? read.text : null
}

export function PastedTextChip({ attachment, save, putBack }: { attachment: Attachment; save: (text: string) => void; putBack: (text: string) => void }) {
  const text = usePastedText(attachment)
  const [open, setOpen] = useState(false)
  const summary = pasteSummary(text ?? '', attachment.data.size)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={text === null}
        aria-label={`Pasted text, ${summary.size}: ${summary.firstLine}`}
        aria-description="Opens it to read, change, or put back in your message"
        className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[12px] bg-ink/8 pr-5 pl-3 text-left outline-none hover:bg-ink/12 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <AlignLeft className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
        <span className="flex max-w-[200px] min-w-0 flex-col">
          <span className="truncate text-[13px] text-ink">{summary.firstLine || 'Pasted text'}</span>
          <span className="truncate text-[11px] text-secondary-ink">Pasted text, {summary.size}</span>
        </span>
      </button>
      {text !== null && <PastedTextDialog key={String(open)} open={open} onOpenChange={setOpen} text={text} save={save} putBack={putBack} />}
    </>
  )
}

/** The pasted text, to read or change before it goes, or to put back in the message. */
function PastedTextDialog({ open, onOpenChange, text, save, putBack }: { open: boolean; onOpenChange: (open: boolean) => void; text: string; save: (text: string) => void; putBack: (text: string) => void }) {
  const [edited, setEdited] = useState(text)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(640px,calc(100%-32px))] flex-col bg-floating shadow-float sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Pasted Text</DialogTitle>
          <DialogDescription>It goes with your message as a text file. Emptying it removes the file.</DialogDescription>
        </DialogHeader>
        <textarea
          value={edited}
          onChange={(event) => setEdited(event.target.value)}
          aria-label="Pasted text"
          spellCheck={false}
          className="thin-scroll min-h-[280px] flex-1 resize-none rounded-lg border border-border bg-pane p-3 font-mono text-[12.5px] leading-snug text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
        <DialogFooter className="sm:justify-between">
          <Button
            variant="outline"
            aria-description="Removes the attachment and puts the text in the message box"
            onClick={() => {
              putBack(edited)
              onOpenChange(false)
            }}
          >
            <Undo2 aria-hidden="true" />
            Put Back in Message
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                save(edited)
                onOpenChange(false)
              }}
            >
              Done
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
