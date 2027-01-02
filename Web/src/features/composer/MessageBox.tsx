/**
 * The rounded message box shared by chats and rooms: a growing text field, Send, and Stop while
 * something runs. `/` offers skills and commands, and in rooms `@` suggests members to mention. On
 * a wide page it's two rows at rest, the text and then `+` and the corner button; on a phone one
 * row, with the text over the buttons while you type in a chat or dictate. A call sits in the same
 * card above the row. A long paste goes as a text file (`longPaste.ts`), and a long draft opens in
 * a larger editor (`DraftEditor`).
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Reveal } from '@/components/Reveal'
import { approvalKeyChoice } from '@/features/composer/approvalKeys'
import { AttachButton, AttachmentChips } from '@/features/composer/AttachmentChips'
import { AttachmentProblemLine } from '@/features/composer/AttachmentTile'
import { expandsAfterLines, useBoxFocus, useGrowingField, usePastedFiles, usePrefill } from '@/features/composer/boxHooks'
import { cornerButtons, SendButtons } from '@/features/composer/ComposerButtons'
import { DraftEditor, ExpandDraftButton } from '@/features/composer/DraftEditor'
import { boxKeyDecision, usesTouch } from '@/features/composer/keys'
import { pastesGoAsText, puttingBack, useLongPaste, withPastes } from '@/features/composer/longPaste'
import { useMacAttach } from '@/features/composer/macAttach'
import { MacAttachLine } from '@/features/composer/MacAttachLine'
import type { MessageBoxProps } from '@/features/composer/messageBoxProps'
import { QuoteChips, ReplyChip } from '@/features/composer/QuoteChips'
import { hasReplies, quotedMessage } from '@/features/composer/quotes'
import { useCommandReturn } from '@/features/composer/sendKey'
import { complete, menuFor, menuText, returnPicks, slashWord, type Suggestion } from '@/features/composer/slash'
import { SuggestionMenu, suggestionOptionId } from '@/features/composer/SuggestionMenu'
import { useVoiceNoteRecorder, VoiceNoteButtons, VoiceNoteDeleteButton, VoiceNoteLevels, VoiceNoteProblem } from '@/features/composer/VoiceNoteParts'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { useShortcut } from '@/features/shell/useShortcuts'
import { DictationCancelButton, DictationFill, DictationProblem, DictationStatus, MicButton } from '@/features/voice/DictationParts'
import { useDictation } from '@/features/voice/useDictation'
import { cn } from '@/lib/utils'
import { pictureNotesMessage } from '@/model/chat/markup'
import { VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'

const buttonSize = 34

export function MessageBox(props: MessageBoxProps) {
  const { text, onText, attaching, quotes, editing, phone } = props
  const field = useRef<HTMLTextAreaElement>(null)
  const listId = useId()
  const commandReturn = useCommandReturn()
  const [highlighted, setHighlighted] = useState(0)
  /** Escape closes the menu until you type again. */
  const [dismissedText, setDismissedText] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  /** The larger editor is open, with where the cursor was in the box. */
  const [editorAt, setEditorAt] = useState<number | null>(null)
  /** Where the next text change or focus puts the cursor, so you type on where a pick, a prefill or the editor ended. */
  const cursorTo = useRef<number | 'end' | null>(null)
  /** What's current when an upload or a take ends, rather than when it began. */
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })

  const fontSize = phone ? 17 : 15
  const lineHeight = phone ? 24 : 21
  const fieldPadding = phone ? 6 : 4
  const voiceNotes = useVoiceNoteRecorder(props.conversation, props.gatewayId, props.transcriptionContactId)
  const recordingNote = voiceNotes.recorder.isRecording
  const { dictation, start: startDictation } = useDictation({
    gatewayId: props.gatewayId,
    contactId: props.transcriptionContactId,
    text,
    onText,
    enabled: !props.inCall && !recordingNote
  })
  const dictating = dictation.isActive
  const layout = `${dictating || recordingNote || (focused && !!props.isChat)}`
  const { lines, wrapped } = useGrowingField(field, text, { lineHeight, padding: fieldPadding }, layout)
  /** The text over the buttons: always on a wide page. A phone's wrapped draft keeps it with the keyboard down too. */
  const expanded = !phone || dictating || recordingNote || (!!props.isChat && (focused || wrapped))

  const menu = menuFor(text, { commands: props.commands?.list ?? null, mentions: props.mentions ?? [], dismissedText })
  const shownHighlight = Math.min(highlighted, Math.max(menu.length - 1, 0))
  const focus = () => field.current?.focus()
  const mac = useMacAttach({ names: attaching?.attachments.map((file) => file.name) ?? [], take: attaching?.take, limit: attaching?.fileLimit, focus })
  const hasNothingToSay = text.trim() === '' && !hasReplies(quotes)
  const hasAttachments = (attaching?.attachments.length ?? 0) > 0
  const pastesAsText = !!attaching && !editing && pastesGoAsText(attaching.attachments, props.isRunning, attaching.canSend)
  const canSubmit =
    dictation.sending === null &&
    !voiceNotes.recorder.isSending &&
    mac.coming === 0 &&
    // While you dictate an empty box can send: the words are coming.
    (pastesAsText ? props.canSend : hasAttachments ? !!attaching?.canSend : props.canSend && (!hasNothingToSay || dictating))
  const apple = isAppleKeyboard()
  const showsExpand = lines > expandsAfterLines && text !== '' && !dictating && !recordingNote && !props.inCall

  const replaceText = (next: string) => {
    cursorTo.current = 'end'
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
  useLayoutEffect(() => {
    const at = cursorTo.current
    if (at === null || !field.current) return
    cursorTo.current = null
    const cursor = at === 'end' ? text.length : Math.min(at, text.length)
    field.current.setSelectionRange(cursor, cursor)
  }, [text])
  useBoxFocus(field, { phone, conversation: props.conversation, quoteCount: quotes.length, focusRequests: props.focusRequests, cursorToEnd: () => field.current?.setSelectionRange(text.length, text.length) })
  usePrefill(field, props.prefill, text, replaceText)
  usePastedFiles(field, attaching?.take, attaching?.fileLimit)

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

  const openEditor = () => setEditorAt(field.current?.selectionEnd ?? text.length)
  const closeEditor = (caret: number) => {
    setEditorAt(null)
    // Once the panel has let go of the keyboard.
    requestAnimationFrame(() => {
      const box = field.current
      if (!box) return
      box.focus()
      const at = Math.min(caret, box.value.length)
      box.setSelectionRange(at, at)
    })
  }
  // The key is this box's while you type in it; File › Open in Editor is for the chat's box anyway.
  useShortcut('openEditor', (event) => (document.activeElement === field.current || !event.isTrusted ? openEditor() : false), editorAt === null)

  const pick = (item: Suggestion) => {
    replaceText(complete(text, item))
    focus()
  }

  /** By touch, sending puts the keyboard away, so the chat has the screen for your message and the reply. */
  const putKeyboardAway = () => {
    if (usesTouch()) field.current?.blur()
  }

  const canRecord = !!attaching && !props.inCall && !editing && !dictating && !recordingNote && !voiceNotes.recorder.isSending && !VoiceNoteRecorder.hasNote(attaching.attachments)
  const recordNote = () => {
    // A note that runs out of time waits in the box.
    voiceNotes.start((files) => latest.current.attaching?.add(files))
    focus()
  }
  useShortcut('voiceNote', (event) => (event.repeat ? undefined : recordNote()), canRecord)
  /** The note goes alone, at once: what's in the box stays there. It waits there too when it can't go. */
  const sendNote = () => {
    const to = attaching
    void voiceNotes.recorder.finish((notes) => {
      if (!to?.canSend) return to?.take({ attachments: notes, notice: null })
      void voiceNotes.recorder
        .message('', notes)
        .then((message) => to.send(message, notes))
        .then((ok) => {
          if (!ok) to.take({ attachments: notes, notice: null })
        })
    })
    focus()
  }

  const submit = (queueing = false) => {
    if (recordingNote) return sendNote()
    if (!canSubmit) return
    // Send while dictating sends what you said, once its last words are in.
    if (dictating) return dictation.sendOnceHeard(queueing, (queues) => heard.current(queues))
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
  // The words land in the box's text before what waited on them goes, a render later.
  const [heardQueueing, setHeardQueueing] = useState<boolean | null>(null)
  const heard = useRef<(queueing: boolean) => void>(() => {})
  heard.current = setHeardQueueing
  useEffect(() => {
    if (heardQueueing === null) return
    setHeardQueueing(null)
    submit(heardQueueing)
    // Once, with the box as it is now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heardQueueing])

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (longPaste.takeUndo(event.nativeEvent)) {
      event.preventDefault()
      return
    }
    if (recordingNote) {
      // Return sends it and Esc only pauses: a slip shouldn't lose what was said.
      if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return
      event.preventDefault()
      if (event.key === 'Escape') voiceNotes.recorder.pause()
      else if (voiceNotes.recorder.phase !== 'starting') sendNote()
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
        returnPicks: menu.length > 0 && returnPicks(text, menu[shownHighlight]!),
        commandReturn,
        touch: usesTouch(),
        editing: !!editing,
        quotes: quotes.length
      },
      apple
    )
    switch (decision.kind) {
      case 'ignore':
      case 'lineBreak':
        return
      case 'pick':
        pick(menu[shownHighlight]!)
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
        cursorTo.current = 'end'
        break
      case 'dropQuote':
        props.onQuotes(quotes.slice(0, -1))
        break
    }
    event.preventDefault()
  }

  const buttons = cornerButtons({
    isUploading: !!attaching?.isUploading || voiceNotes.recorder.isSending,
    isRunning: props.isRunning,
    // Pastes going as text are words to send: they steer a reply rather than wait for it.
    hasNothingToSay: hasNothingToSay && !pastesAsText,
    hasAttachments: hasAttachments && !pastesAsText,
    dictating,
    inCall: !!props.inCall,
    canQueue: !!props.queue,
    stopsInCorner: !phone && !!props.isChat
  })
  const placeholder = dictating ? '' : quotes.length > 0 ? 'Reply' : props.placeholder

  const chips = attaching && hasAttachments && (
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
  )
  const attach = attaching && (
    <AttachButton
      phone={phone}
      size={buttonSize}
      onAdd={attaching.add}
      mac={phone || editing ? null : mac}
    />
  )
  const mic = (start: () => void, voiceNote: (() => void) | null) => !props.inCall && <MicButton dictation={dictation} start={start} size={buttonSize} voiceNote={voiceNote} />

  return (
    <div className="flex flex-col gap-2">
      {menu.length > 0 && <SuggestionMenu id={listId} items={menu} highlighted={shownHighlight} highlight={setHighlighted} pick={pick} />}
      <div
        data-slot="message-box"
        className={cn('relative overflow-hidden border', phone ? 'border-border bg-floating shadow-float' : 'rounded-3xl border-box-edge bg-surface')}
        style={phone ? { borderRadius: buttonSize / 2 + 6 } : undefined}
      >
        <Reveal>{props.tray && <div className="border-b border-border">{props.tray}</div>}</Reveal>
        <div
          className={cn('relative flex flex-col gap-1', phone ? 'p-1.5' : 'min-h-[88px] px-4 pt-2 pb-2.5')}
          // Anywhere in the box that isn't a button puts the cursor in the text.
          onMouseDown={(event) => {
            if (event.target !== event.currentTarget && !(event.target instanceof Element && event.target.hasAttribute('data-box-row'))) return
            event.preventDefault()
            focus()
          }}
        >
          {quotes.length > 0 && <QuoteChips quotes={quotes} onChange={props.onQuotes} focusBox={focus} />}
          {editing && <ReplyChip text={editing.label} cancelLabel="Stop editing" onCancel={() => (editing.stop(), focus())} />}
          {chips}
          {attaching && <MacAttachLine mac={mac} />}
          {attaching?.notice ? (
            <AttachmentProblemLine text={attaching.notice} onDismiss={attaching.clearNotice} />
          ) : hasAttachments && props.isRunning && !pastesAsText && (
            // Files can't join a running reply: they wait in the queue with the message, or, with no queue, for the reply to end.
            <p className="px-2 text-[12px] text-secondary-ink">{props.queue ? 'Queued with your message until the reply ends.' : 'Files go when the reply ends. Stop it to send now.'}</p>
          )}
          <div
            data-box-row=""
            className="grid grow items-end gap-x-2 gap-y-1"
            style={
              expanded
                ? { gridTemplateColumns: 'auto 1fr auto', gridTemplateRows: '1fr auto', gridTemplateAreas: '"text text text" "lead fill trail"' }
                : { gridTemplateColumns: attach ? 'auto 1fr auto' : '1fr auto', gridTemplateAreas: attach ? '"lead text trail"' : '"text trail"' }
            }
          >
            <div className="flex empty:hidden" style={{ gridArea: 'lead' }}>
              {recordingNote ? (
                <VoiceNoteDeleteButton recorder={voiceNotes.recorder} size={buttonSize} done={focus} />
              ) : dictating ? (
                <DictationCancelButton dictation={dictation} size={buttonSize} done={focus} />
              ) : (
                attach
              )}
            </div>
            {(recordingNote || (dictating && phone)) && (
              // How long and how loud, between the row's buttons.
              <div className="flex min-w-0 self-center" style={{ gridArea: 'fill' }}>
                {recordingNote ? <VoiceNoteLevels recorder={voiceNotes.recorder} /> : <DictationFill dictation={dictation} />}
              </div>
            )}
            <textarea
              ref={field}
              rows={1}
              value={text}
              readOnly={recordingNote}
              data-typing-target=""
              placeholder={placeholder}
              aria-label={quotes.length > 0 ? 'Reply' : props.placeholder}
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
              className={cn(
                'thin-scroll min-w-0 resize-none self-start bg-transparent text-ink outline-none placeholder:text-secondary-ink',
                phone && (expanded ? 'pl-2' : attach ? '' : 'pl-3'),
                showsExpand ? (phone ? 'pr-8' : 'pr-[46px]') : phone ? 'pr-1' : 'pr-2'
              )}
              style={{ gridArea: 'text', fontSize, lineHeight: `${lineHeight}px`, paddingTop: fieldPadding, paddingBottom: fieldPadding }}
            />
            <div className="flex min-w-0 items-center gap-1.5" style={{ gridArea: 'trail', justifySelf: 'end' }}>
              {recordingNote ? (
                <VoiceNoteButtons recorder={voiceNotes.recorder} size={buttonSize} accent={props.accent} send={sendNote} />
              ) : (
                <>
                  {dictating && !phone && <DictationStatus dictation={dictation} />}
                  {mic(() => (startDictation(), focus()), canRecord ? recordNote : null)}
                  <SendButtons
                    buttons={buttons}
                    accent={props.accent}
                    phone={phone}
                    size={buttonSize}
                    canSubmit={canSubmit}
                    cantSend={props.cantSend}
                    sending={dictation.sending}
                    dictating={dictating}
                    stopLabel={props.stopLabel}
                    stopTip={`${buttons.stop ? 'Stop' : props.stopLabel} (${apple ? '⌘.' : 'Ctrl+.'})`}
                    queueTip={`Sends when this reply ends (${apple ? '⌥↵' : 'Alt+Enter'})`}
                    onStop={props.stop}
                    onSend={() => submit()}
                    onQueue={() => submit(true)}
                  />
                </>
              )}
            </div>
          </div>
          <DictationProblem dictation={dictation} />
          <VoiceNoteProblem recorder={voiceNotes.recorder} />
          {showsExpand && <ExpandDraftButton phone={phone} onClick={openEditor} />}
        </div>
      </div>
      <DraftEditor
        open={editorAt !== null}
        phone={phone}
        text={text}
        onText={onText}
        caret={editorAt ?? 0}
        accent={props.accent}
        canSubmit={canSubmit}
        chips={chips}
        attach={attach}
        // The row a note records in is the box's, behind it.
        mic={mic(startDictation, null)}
        onSend={() => {
          if (!canSubmit) return
          submit()
          closeEditor(0)
        }}
        onQueue={
          props.queue && props.isRunning
            ? () => {
                if (!canSubmit) return
                submit(true)
                closeEditor(0)
              }
            : null
        }
        onClose={closeEditor}
      />
    </div>
  )
}
