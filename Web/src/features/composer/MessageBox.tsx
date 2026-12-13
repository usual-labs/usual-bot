/**
 * Port of UsualUI/Thread/MessageBox.swift, with ComposerLayout.swift, TypedLineBreak.swift and the
 * web's side of TypingFocus.swift and PastedAttachments.swift.
 *
 * The rounded message box shared by chats and rooms: a growing text field, Send, and Stop while
 * something runs and the box is empty. `/` offers skills and commands, and in rooms `@` suggests
 * members to mention. The text gets the box's whole width and the buttons a row below it while you
 * dictate, on a phone while you type in a chat, and on a wide page once your text wraps. A long
 * paste goes as a text file (`longPaste.ts`).
 * InlinePredictions.swift isn't ported: the browser or the system offers its own.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { DictationButton } from '@/features/voice/DictationButton'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { isEditable } from '@/features/shell/useShortcuts'
import { cn } from '@/lib/utils'
import { AttachButton, AttachmentChips } from '@/features/composer/AttachmentChips'
import { attachmentsFrom, pastedFiles } from '@/features/composer/attachments'
import { pastesGoAsText, puttingBack, useLongPaste, withPastes } from '@/features/composer/longPaste'
import { addScreenSnapshot, canSnapshotScreen } from '@/features/composer/screenSnapshot'
import { SendButtons, sendButtonKind } from '@/features/composer/ComposerButtons'
import { type ApprovalKeys, approvalKeyChoice } from '@/features/composer/approvalKeys'
import { boxKeyDecision, usesTouch } from '@/features/composer/keys'
import { QuoteChips, ReplyChip } from '@/features/composer/QuoteChips'
import { hasReplies, quotedMessage } from '@/features/composer/quotes'
import { useCommandReturn } from '@/features/composer/sendKey'
import { complete, menuFor, menuText, type Mention, returnPicks, slashWord, type Suggestion } from '@/features/composer/slash'
import { SuggestionMenu, suggestionOptionId } from '@/features/composer/SuggestionMenu'
import { useVoiceNoteRecorder, VoiceNoteCancelButton, VoiceNoteLevels, VoiceNoteProblem, VoiceNoteStopButton } from '@/features/composer/VoiceNoteParts'
import { pictureNotesMessage } from '@/model/chat/markup'
import { VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'
import type { Attachment } from '@/model/chat/attachment'
import type { SlashCommand } from '@/model/chat/slashCommand'
import type { DraftQuote } from '@/model/drafts'

/** What a message box needs to send files with a message. Rooms have none: they take text only. */
export interface AttachmentSending {
  attachments: Attachment[]
  add: (files: Attachment[]) => void
  remove: (attachment: Attachment) => void
  /** A file changed in the box: a long paste you edited. */
  update: (attachment: Attachment) => void
  /** Between turns, or into the queue behind a reply, and not already uploading. */
  canSend: boolean
  isUploading: boolean
  /** Chats: Record Voice Note in the + menu. */
  takesVoiceNotes?: boolean
  send: (text: string, files: Attachment[]) => Promise<boolean>
  sent: (files: Attachment[]) => void
}

export interface MessageBoxProps {
  /** The chat or room this box writes to. */
  conversation: string
  gatewayId: string
  /** What's typed and not sent: the conversation's draft, or the edit's text. */
  text: string
  onText: (text: string) => void
  placeholder: string
  isRunning: boolean
  canSend: boolean
  /** Why nothing can be sent right now, in words: greyed Send says it. */
  cantSend: string | null
  stopLabel: string
  /** The Bot's colour on Send and the call; `null` in a room. */
  accent: string | null
  mentions?: Mention[]
  attaching?: AttachmentSending | null
  /** Messages you're replying to and words you added from them, quoted in front of yours. */
  quotes: DraftQuote[]
  onQuotes: (quotes: DraftQuote[]) => void
  /** Chats only: you're rewriting a message of yours; Send replaces it. */
  editing?: { label: string; stop: () => void } | null
  startCall?: (() => void) | null
  /** While a call runs it has the microphone, so the box offers no mic or call. */
  inCall?: boolean
  /** Whose speech-to-text hears dictation: the chat's Bot, or `null` in a room (the gateway's own). */
  transcriptionContactId: string | null
  /** Skills and commands to offer after `/`; reloaded each time the menu opens. */
  commands?: { list: SlashCommand[]; load: () => void } | null
  /** Text given back to the box (`/retry`, a queued message's Edit, a failed room message). */
  prefill?: { text: string | null; take: () => void; ahead: boolean } | null
  /** Chats only: on a phone the box opens up while you type. */
  opensForTyping?: boolean
  /** Chats only, while a reply runs: queues the message for when the reply ends, where Send steers it. */
  queue?: ((text: string) => void) | null
  send: (text: string) => void
  stop: () => void
  /** Goes up when something wants the box focused: a quote added, Edit. */
  focusRequests: number
  phone: boolean
  /** The oldest approval waiting above, which Return, 1 and 2 answer while the box is empty (`approvalKeys.ts`). */
  approvalKeys?: ApprovalKeys | null
}

/** Up to eight lines, then a scroll bar. */
const maxLines = 8

/**
 * The dictation controls in the box's own look: the mic is a bare icon on the Mac and a grey disc on
 * a phone, the box's size, rather than a floating button; while it listens it stays filled.
 */
function dictationLook(phone: boolean): string {
  return phone
    ? '[&_button]:size-[34px] [&_button]:shadow-none [&_button:not([aria-pressed=true])]:bg-ink/8'
    : '[&_button]:size-7 [&_button]:shadow-none [&_button:not([aria-pressed=true])]:bg-transparent [&_button:not([aria-pressed=true])]:text-secondary-ink [&_button:not([aria-pressed=true]):hover]:bg-ink/8 [&_button:not([aria-pressed=true]):hover]:text-ink'
}

export function MessageBox(props: MessageBoxProps) {
  const { text, onText, attaching, quotes, editing, phone } = props
  const field = useRef<HTMLTextAreaElement>(null)
  const listId = useId()
  const commandReturn = useCommandReturn()
  const [highlighted, setHighlighted] = useState(0)
  /** Escape closes the menu until you type again. */
  const [dismissedText, setDismissedText] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  const [dictating, setDictating] = useState(false)
  /** The text has wrapped, so it keeps the box's whole width until the box empties: the wider field would otherwise unwrap it and close the box again. */
  const [wrapped, setWrapped] = useState(false)
  /** The next text change puts the cursor at its end, so you type on where a pick or prefill ended. */
  const cursorToEnd = useRef(false)
  /** What's current when an upload ends, rather than when it began. */
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })

  const fontSize = phone ? 17 : 15
  const lineHeight = phone ? 24 : 22
  const buttonSize = phone ? 34 : 28
  // Wide: 8 around the buttons, so one line is 44 px, roomier than the header's (PR #178).
  const inset = phone ? 6 : 8
  const fieldPadding = phone ? 5 : 3
  const voiceNotes = useVoiceNoteRecorder(props.conversation, props.gatewayId, props.transcriptionContactId)
  const recordingNote = voiceNotes.recorder.isRecording
  const expanded = dictating || recordingNote || (phone ? focused && !!props.opensForTyping : wrapped)

  const menu = menuFor(text, { commands: props.commands?.list ?? null, mentions: props.mentions ?? [], dismissedText })
  const shownHighlight = Math.min(highlighted, Math.max(menu.length - 1, 0))
  const isEmpty = text.trim() === ''
  const hasNothingToSay = isEmpty && !hasReplies(quotes)
  const hasAttachments = (attaching?.attachments.length ?? 0) > 0
  const pastesAsText = !!attaching && !editing && pastesGoAsText(attaching.attachments, props.isRunning, attaching.canSend)
  const canSubmit = !dictating && !voiceNotes.recorder.isSending && (pastesAsText ? props.canSend : hasAttachments ? !!attaching?.canSend : props.canSend && !hasNothingToSay)
  const apple = isAppleKeyboard()

  const focus = () => field.current?.focus()
  const replaceText = (next: string) => {
    cursorToEnd.current = true
    onText(next)
  }
  const longPaste = useLongPaste({
    text,
    replaceText,
    attachments: attaching?.attachments ?? null,
    add: (files) => attaching?.add(files),
    remove: (file) => attaching?.remove(file),
    takesPastes: !editing && !dictating,
    apple
  })

  // Grows with the text, up to eight lines; on a wide page, wrapping opens the box.
  useLayoutEffect(() => {
    const element = field.current
    if (!element) return
    element.style.height = 'auto'
    const full = element.scrollHeight
    element.style.height = `${Math.min(full, maxLines * lineHeight + fieldPadding * 2)}px`
    if (text === '') setWrapped(false)
    else if (full > lineHeight + fieldPadding * 2 + 4) setWrapped(true)
    if (cursorToEnd.current) {
      cursorToEnd.current = false
      element.setSelectionRange(text.length, text.length)
    }
  }, [text, lineHeight, fieldPadding, expanded])

  const shownMenuText = menuText(text)
  useEffect(() => {
    setHighlighted(0)
    setDismissedText((dismissed) => (dismissed === shownMenuText ? dismissed : null))
  }, [shownMenuText])

  // The menu reads the gateway's list each time it opens, so a skill switched on a moment ago shows.
  const slashOpen = !!props.commands && slashWord(shownMenuText) !== null
  const load = props.commands?.load
  useEffect(() => {
    if (slashOpen) load?.()
    // Only on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slashOpen])

  // Opening a chat is for typing in it; on a phone that would raise the keyboard. A chat opened
  // from the sidebar's rows leaves focus there, so ↑/↓ goes on moving through the chats; typing
  // still lands here (the shell's useTypingFocus), as on the Mac.
  useEffect(() => {
    if (phone || usesTouch()) return
    if (document.activeElement instanceof Element && document.activeElement.closest('[data-contact-id]')) return
    field.current?.focus({ preventScroll: true })
  }, [phone, props.conversation])

  // Replying, adding words you selected, or Edit is for typing on.
  const quoteCount = quotes.length
  const previousQuotes = useRef(quoteCount)
  useEffect(() => {
    if (quoteCount > previousQuotes.current) field.current?.focus()
    previousQuotes.current = quoteCount
  }, [quoteCount])
  useEffect(() => {
    if (props.focusRequests > 0) {
      cursorToEnd.current = true
      field.current?.focus()
    }
  }, [props.focusRequests])

  // Text given back: ahead of anything typed since, so neither is lost; an edit starts from it alone.
  // Taking it changes nothing the page watches, so the same words given twice still arrive: each
  // render's `prefill` is taken at most once.
  const prefill = props.prefill
  const taken = useRef<MessageBoxProps['prefill']>(null)
  useEffect(() => {
    if (!prefill || prefill.text === null || taken.current === prefill) return
    taken.current = prefill
    const given = prefill.text
    prefill.take()
    replaceText(isEmpty || !prefill.ahead ? given : given + '\n\n' + text)
    field.current?.focus()
  })

  // ⌘V of a copied file or picture attaches it, in the box or while nothing else takes typing.
  const canAttach = !!attaching
  const add = attaching?.add
  useEffect(() => {
    if (!canAttach) return
    const listener = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !event.clipboardData) return
      if (event.target !== field.current && isEditable(event.target)) return
      const files = pastedFiles(event.clipboardData)
      if (!files) return
      event.preventDefault()
      void attachmentsFrom(files, true).then((picked) => add?.(picked))
      field.current?.focus()
    }
    window.addEventListener('paste', listener)
    return () => window.removeEventListener('paste', listener)
  }, [canAttach, add])

  const pick = (item: Suggestion) => {
    replaceText(complete(text, item))
    focus()
  }

  const submit = (queueing = false) => {
    // Return while a voice note records stops it; it then waits in the box with the rest.
    if (recordingNote) return void voiceNotes.recorder.finish()
    if (!canSubmit) return
    if (attaching && pastesAsText) {
      // Long pastes that can't go as files now go as text: to wait offline, or to steer.
      const pastes = attaching.attachments
      const message = quotedMessage(quotes, text)
      longPaste.forgetUndo()
      attaching.sent(pastes)
      onText('')
      if (quotes.length > 0) props.onQuotes([])
      putKeyboardAway()
      void withPastes(message, pastes).then((full) => (queueing && props.queue ? props.queue(full) : props.send(full)))
      return
    }
    if (attaching && hasAttachments && !editing) {
      // Text and files leave together once every file is up; a failure keeps both here.
      const draft = text
      const files = attaching.attachments
      const quoted = quotes
      putKeyboardAway()
      // Notes on marked-up pictures go as text: the Bot reads them with the numbered pins. A voice
      // note's words go after them, once the Bot's speech-to-text has them.
      void voiceNotes.recorder
        .message(pictureNotesMessage(quotedMessage(quoted, draft), files), files)
        .then((message) => attaching.send(message, files))
        .then((ok) => {
          if (!ok) return
          if (latest.current.text === draft) latest.current.onText('')
          // Quotes added while the files went up wait for the next message.
          latest.current.onQuotes(latest.current.quotes.filter((quote) => !quoted.some((sent) => JSON.stringify(sent) === JSON.stringify(quote))))
          attaching.sent(files)
        })
      return
    }
    // Emptied before it goes: sending an edit ends it, and the box is then your draft's again.
    const message = quotedMessage(quotes, text)
    onText('')
    if (queueing && props.queue) props.queue(message)
    else props.send(message)
    if (quotes.length > 0) props.onQuotes([])
    putKeyboardAway()
  }

  /** By touch, sending puts the keyboard away, so the chat has the screen for your message and the reply. */
  const putKeyboardAway = () => {
    if (usesTouch()) field.current?.blur()
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (longPaste.takeUndo(event.nativeEvent)) {
      event.preventDefault()
      return
    }
    const boxEmpty = text === '' && quotes.length === 0 && !hasAttachments && !editing && menu.length === 0 && !dictating
    const approval = props.approvalKeys && !usesTouch() ? approvalKeyChoice(event.nativeEvent, boxEmpty, props.approvalKeys.choices) : null
    if (approval) {
      event.preventDefault()
      props.approvalKeys?.answer(approval)
      return
    }
    const decision = boxKeyDecision(
      event.nativeEvent,
      {
        menuCount: menu.length,
        returnPicks: menu.length > 0 && returnPicks(text, menu[shownHighlight]),
        commandReturn,
        touch: usesTouch(),
        editing: !!editing,
        quotes: quotes.length
      },
      isAppleKeyboard()
    )
    switch (decision.kind) {
      case 'ignore':
      case 'lineBreak':
        return
      case 'pick':
        pick(menu[shownHighlight])
        break
      case 'move':
        setHighlighted((shownHighlight + decision.by + menu.length) % menu.length)
        break
      case 'closeMenu':
        setDismissedText(shownMenuText)
        break
      case 'send':
        submit(decision.queueing)
        break
      case 'stopEditing':
        editing?.stop()
        cursorToEnd.current = true
        break
      case 'dropQuote':
        props.onQuotes(quotes.slice(0, -1))
        break
    }
    event.preventDefault()
  }

  const kind = sendButtonKind({
    isUploading: !!attaching?.isUploading || voiceNotes.recorder.isSending,
    isRunning: props.isRunning,
    // Pastes going as text are words to send: they steer a reply rather than wait for it.
    hasNothingToSay: hasNothingToSay && !pastesAsText,
    hasAttachments: hasAttachments && !pastesAsText,
    dictating,
    inCall: !!props.inCall,
    canCall: !!props.startCall,
    canQueue: !!props.queue,
    canSubmit
  })
  const placeholder = quotes.length > 0 ? 'Reply…' : props.placeholder

  return (
    <div className="flex flex-col gap-2">
      {menu.length > 0 && <SuggestionMenu id={listId} items={menu} highlighted={shownHighlight} highlight={setHighlighted} pick={pick} />}
      <div
        className="flex flex-col gap-1 border border-border bg-floating shadow-float"
        style={{ padding: inset, borderRadius: buttonSize / 2 + inset }}
        // Anywhere in the box that isn't a button puts the cursor in the text.
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            event.preventDefault()
            focus()
          }
        }}
      >
        {quotes.length > 0 && <QuoteChips quotes={quotes} onChange={props.onQuotes} focusBox={focus} />}
        {editing && <ReplyChip text={editing.label} cancelLabel="Stop editing" onCancel={() => (editing.stop(), focus())} />}
        {attaching && hasAttachments && (
          <>
            <AttachmentChips
              attachments={attaching.attachments}
              onRemove={attaching.remove}
              voiceNotes={voiceNotes.recorder}
              onReplace={editing ? null : attaching.update}
              pastes={{
                save: (file, words) => {
                  longPaste.forgetUndo()
                  if (words === '') attaching.remove(file)
                  else attaching.update({ ...file, data: new Blob([words], { type: 'text/plain' }) })
                },
                putBack: (file, words) => {
                  longPaste.forgetUndo()
                  attaching.remove(file)
                  replaceText(puttingBack(latest.current.text, words))
                  focus()
                }
              }}
            />
            {props.isRunning && !pastesAsText && (
              // Files can't join a running reply: they wait in the queue with the message, or, with no queue, for the reply to end.
              <p className="px-2 text-[12px] text-secondary-ink">
                {props.queue ? 'These wait in the queue with your message, and go when the reply ends.' : 'Files go once the reply ends. Stop it to send them now.'}
              </p>
            )}
          </>
        )}
        <div
          className="grid items-end gap-x-2 gap-y-1"
          style={
            expanded
              ? {
                  gridTemplateColumns: 'auto 1fr auto',
                  gridTemplateAreas: dictating ? '"text text text" "trail trail trail"' : recordingNote ? '"text text text" "lead note trail"' : '"text text text" "lead . trail"'
                }
              : { gridTemplateColumns: attaching && !dictating ? 'auto 1fr auto' : '1fr auto', gridTemplateAreas: attaching && !dictating ? '"lead text trail"' : '"text trail"' }
          }
        >
          {attaching && !dictating && (
            <div style={{ gridArea: 'lead' }}>
              {recordingNote ? (
                <VoiceNoteCancelButton recorder={voiceNotes.recorder} phone={phone} size={buttonSize} done={focus} />
              ) : (
                <AttachButton
                  phone={phone}
                  size={buttonSize}
                  onAdd={attaching.add}
                  onVoiceNote={
                    attaching.takesVoiceNotes && !props.inCall && !editing && !VoiceNoteRecorder.hasNote(attaching.attachments)
                      ? () => voiceNotes.start((files) => latest.current.attaching?.add(files))
                      : null
                  }
                  onScreen={!phone && !editing && canSnapshotScreen() ? () => addScreenSnapshot(attaching.attachments, (files) => latest.current.attaching?.add(files), focus) : null}
                />
              )}
            </div>
          )}
          {recordingNote && (
            // How long and how loud, between the ✕ and Stop.
            <div className="flex min-w-0 self-center" style={{ gridArea: 'note' }}>
              <VoiceNoteLevels recorder={voiceNotes.recorder} />
            </div>
          )}
          <textarea
            ref={field}
            rows={1}
            value={text}
            data-typing-target=""
            placeholder={placeholder}
            aria-label={placeholder}
            aria-keyshortcuts={commandReturn ? (apple ? 'Meta+Enter' : 'Control+Enter') : 'Enter'}
            role={menu.length > 0 ? 'combobox' : undefined}
            aria-expanded={menu.length > 0 ? true : undefined}
            aria-controls={menu.length > 0 ? listId : undefined}
            aria-autocomplete={menu.length > 0 ? 'list' : undefined}
            aria-activedescendant={menu.length > 0 ? suggestionOptionId(listId, shownHighlight) : undefined}
            onChange={(event) => {
              longPaste.forgetUndo()
              onText(event.target.value)
            }}
            onPaste={longPaste.onPaste}
            onKeyDown={onKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            className={cn('thin-scroll min-w-0 resize-none bg-transparent text-ink outline-none placeholder:text-secondary-ink', expanded ? 'px-2' : attaching && !dictating ? 'pr-1' : 'pl-3')}
            style={{ gridArea: 'text', fontSize, lineHeight: `${lineHeight}px`, paddingTop: fieldPadding, paddingBottom: fieldPadding }}
          />
          <div className={cn('flex items-center gap-1.5', dictating && 'min-w-0')} style={{ gridArea: 'trail', justifySelf: dictating ? 'stretch' : 'end' }}>
            {recordingNote && <VoiceNoteStopButton recorder={voiceNotes.recorder} phone={phone} size={buttonSize} done={focus} />}
            {!props.inCall && !recordingNote && (
              <div className={cn('flex min-w-0 items-center', dictationLook(phone), dictating && 'flex-1 [&>[data-slot=dictation]]:flex-1')}>
                <DictationButton
                  gatewayId={props.gatewayId}
                  contactId={props.transcriptionContactId}
                  text={text}
                  onChange={onText}
                  onText={onText}
                  onActiveChange={setDictating}
                />
              </div>
            )}
            {!recordingNote && (
              <SendButtons
                kind={kind}
                accent={props.accent}
                phone={phone}
                size={buttonSize}
                canSubmit={canSubmit}
                cantSend={dictating ? 'Wait for your words to arrive.' : props.cantSend}
                stopLabel={props.stopLabel}
                stopTip={`${props.stopLabel} (${apple ? '⌘.' : 'Ctrl+.'})`}
                queueTip={`Send when this reply ends (${apple ? '⌥↵' : 'Alt+Enter'})`}
                onStop={props.stop}
                onCall={() => props.startCall?.()}
                onSend={() => submit()}
                onQueue={() => submit(true)}
              />
            )}
          </div>
        </div>
        <VoiceNoteProblem recorder={voiceNotes.recorder} />
      </div>
    </div>
  )
}
