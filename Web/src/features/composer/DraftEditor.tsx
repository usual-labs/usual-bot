/**
 * Port of UsualUI/Thread/DraftEditor.swift and DraftExpand.swift: a larger editor for a long
 * draft. It edits the message box's own text, files and dictation: nothing is copied, and closing
 * leaves the draft in the box with the cursor where it was. A panel over the chat on a wide page,
 * the whole page on a phone.
 */
import { ArrowUp, ChevronDown, ListEnd, Maximize2, X } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { DialogOverlay, DialogPortal } from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ComposerButton } from '@/features/composer/ComposerButtons'
import { isAppleKeyboard, withShortcut } from '@/features/shell/keyboard'
import { cn } from '@/lib/utils'
import { watch } from '@/model/watch/watch'

/** In the box's top right corner once the draft has grown: a bare glyph, no fill. */
export function ExpandDraftButton({ phone, onClick }: { phone: boolean; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label="Expand Draft"
          aria-description="Opens the draft in a larger editor."
          onClick={onClick}
          className={cn('absolute grid cursor-pointer place-items-center rounded-md text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50', phone ? 'top-px right-px size-11' : 'top-2 right-8 size-7')}
        >
          <Maximize2 className={phone ? 'size-[15px]' : 'size-[13px]'} strokeWidth={2.25} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{withShortcut('Open in editor', 'openEditor')}</TooltipContent>
    </Tooltip>
  )
}

export function DraftEditor({
  open,
  phone,
  text,
  onText,
  caret,
  accent,
  canSubmit,
  chips,
  attach,
  mic,
  onSend,
  onQueue,
  onClose
}: {
  open: boolean
  phone: boolean
  text: string
  onText: (text: string) => void
  /** Where the cursor was in the box as it opened. */
  caret: number
  accent: string | null
  canSubmit: boolean
  chips: ReactNode
  attach: ReactNode
  mic: ReactNode
  onSend: () => void
  /** Where there's a queue and a reply runs. */
  onQueue: (() => void) | null
  /** With where the cursor is now. */
  onClose: (caret: number) => void
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const close = () => {
    watch('draft.editor', { state: 'close' })
    onClose(field.current?.selectionEnd ?? text.length)
  }
  useLayoutEffect(() => {
    if (open) watch('draft.editor', { state: 'open' })
  }, [open])
  const apple = isAppleKeyboard()
  const size = phone ? 44 : 30
  const buttons = (
    <>
      {onQueue && (
        <ComposerButton label="Queue" tip="Sends when this reply ends" size={size} disabled={!canSubmit} onClick={onQueue}>
          <ListEnd className="size-[17px]" aria-hidden="true" />
        </ComposerButton>
      )}
      <ComposerButton label="Send" look="prominent" accent={accent} size={size} disabled={!canSubmit} onClick={onSend}>
        <ArrowUp className="size-4" strokeWidth={2.5} aria-hidden="true" />
      </ComposerButton>
    </>
  )
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && close()}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          data-draft-editor=""
          aria-describedby={undefined}
          className={cn(
            'fixed z-50 flex flex-col outline-none',
            phone
              ? 'desktop-lights-below inset-0 bg-pane pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
              : 'top-1/2 left-1/2 h-[min(448px,calc(100vh-80px))] w-[min(640px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-box-edge bg-surface shadow-float'
          )}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            field.current?.focus()
            field.current?.setSelectionRange(caret, caret)
          }}
          // The box takes the keyboard back with the cursor where it is now.
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <DialogPrimitive.Title className="sr-only">Draft</DialogPrimitive.Title>
          <div className={cn('flex items-center justify-between', phone ? 'px-3 pt-2' : 'px-3 pt-2.5')}>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" aria-label="Close" onClick={close} className="grid cursor-pointer place-items-center rounded-full text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50" style={{ width: size, height: size }}>
                  {phone ? <ChevronDown className="size-6" aria-hidden="true" /> : <X className="size-4" strokeWidth={2.5} aria-hidden="true" />}
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Close</TooltipContent>
            </Tooltip>
            <div className="flex items-center gap-2">{buttons}</div>
          </div>
          <div className="px-4 empty:hidden">{chips}</div>
          <textarea
            ref={field}
            value={text}
            aria-label="Draft"
            onChange={(event) => onText(event.target.value)}
            onKeyDown={(event) => {
              // An input method's own Return.
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              if (event.key !== 'Enter' || !(apple ? event.metaKey : event.ctrlKey)) return
              event.preventDefault()
              if (event.altKey && onQueue) onQueue()
              else onSend()
            }}
            className={cn('thin-scroll min-h-0 flex-1 resize-none bg-transparent text-ink outline-none', phone ? 'px-4 py-2 text-[18px]' : 'px-4 py-2 text-[15px] leading-[1.45]')}
          />
          <div className={cn('flex items-center justify-between', phone ? 'px-4 pb-2' : 'px-3 pb-2.5')}>
            {attach ?? <span />}
            {!phone && <span className="text-[11px] text-secondary-ink">{apple ? 'Esc closes · ⌘Return sends' : 'Esc closes · Ctrl+Enter sends'}</span>}
            {mic ?? <span />}
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </DialogPrimitive.Root>
  )
}
