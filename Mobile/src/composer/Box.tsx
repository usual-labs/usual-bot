/**
 * The message box of a chat and of a room: it grows with what you write, takes files, speech and
 * voice notes, and its button sends, stops a reply, or calls. While you type in a chat the words get
 * the box's whole width, with the buttons under them.
 */
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import * as Haptics from 'expo-haptics'
import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Keyboard, Linking, StyleSheet, Text, TextInput, type TextInputContentSizeChangeEvent, useWindowDimensions, View } from 'react-native'
import { announce } from '@/components/announce'
import { cornerButtons } from '@/features/composer/ComposerButtons'
import { pastesGoAsText, puttingBack, withPastes } from '@/features/composer/longPaste'
import { hasReplies, isSameQuote, quotedMessage } from '@/features/composer/quotes'
import { complete, menuFor, type Mention, slashWord, type Suggestion } from '@/features/composer/slash'
import { extensionOf } from '@/features/files/fileKind'
import type { SlashCommand } from '@/model/chat/slashCommand'
import { pictureNotesMessage } from '@/model/chat/markup'
import type { DraftQuote } from '@/model/drafts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'
import { stopwatch, Tally, watch } from '@/model/watch/watch'
import { native as parts } from '../../modules/phone-parts'
import { native as pastes } from '../../modules/picture-paste'
import { PlainButton } from '../Controls'
import { calls } from '../call/current'
import { sayProblem } from '../kit/dialogs'
import { Menu, type MenuEntry } from '../kit/Menu'
import { icon } from '../kit/symbols'
import { noteMessaged } from '../outside/suggestions'
import { QuoteChips } from '../QuoteChips'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { asks } from './asked'
import { attached, attachment, pastedText, type PhoneAttachment, wordsIn } from './attached'
import { AttachedFiles } from './AttachedFiles'
import { attachFrom, type Source } from './attach'
import { buttonSize, Recording, RoundButton, SendButtons } from './BoxButtons'
import type { BoxText } from './boxText'
import { longDraftLines, openDraftEditor } from './DraftEditor'
import { longPasteIn } from './longPaste'
import { openMarkup } from './MarkupSheet'
import { openPaste } from './PasteSheet'
import { videos } from './preparing'
import { sendFiles } from './send'
import { Suggestions } from './Suggestions'
import { TakeFill, TakeWords } from './Take'
import { type Hold, TalkButton } from './TalkButton'
import { dictationEars, setDictationEars, useDictation } from './useDictation'
import { longestSeconds } from './videoPlan'
import { useVoiceNotes } from './voiceNotes'

/** How long a letter took from the key to the box, the worst of each few seconds. */
const typing = new Tally('box.typed', 5_000)
const lineHeight = 22
/** One line's box, at least: a button with the same space around it as at the box's end. */
const leastHeight = buttonSize + 14

export interface BoxFiles {
  /** Between turns, or into the queue behind a reply. */
  canSend: boolean
  isUploading: boolean
  takesVoiceNotes: boolean
  /** The most one file may take, and a message's in all where that's limited too: what a video is made to fit. */
  fileLimit: number
  messageLimit?: number
  /** Why these can't go together, if they can't. */
  problem?: (files: PhoneAttachment[]) => string | null
  /** `false` when they stay in the box. */
  send: (words: string, files: PhoneAttachment[]) => Promise<boolean>
}

export interface BoxProps {
  gateway: GatewayModel
  chat: string
  /** Whose speech-to-text hears you: the chat's Bot, or none in a room. */
  profile: string | null
  words: BoxText
  quotes: DraftQuote[]
  setQuotes: (quotes: DraftQuote[]) => void
  placeholder: string
  accent: string
  isRunning: boolean
  canSend: boolean
  /** Why nothing can be sent right now, in words. */
  cantSend: string | null
  /** What the files in it wait for, when that isn't the reply. */
  note?: string | null
  stopLabel: string
  stop: () => void
  send: (words: string) => void
  /** Chats, while a reply runs: for when it ends, where Send steers it. */
  queue: ((words: string) => void) | null
  files: BoxFiles | null
  /** You're rewriting a message of yours; Send replaces it. */
  editing?: { label: string; stop: () => void } | null
  commands: { list: SlashCommand[]; load: () => void }
  mentions?: Mention[]
  /** Text given back to the box: a queued message's Edit, a message that failed. */
  prefill: { text: string | null; take: () => void; ahead: boolean }
  /** Goes up when something wants the box typed in. */
  focusRequests: number
  /** The call with this Bot, over the box's own row (`CallTray`). */
  tray?: ReactNode
  /** Chats: the box opens up while you type. */
  opens?: boolean
  onSent: (closesKeyboard: boolean) => void
}

export function Box(props: BoxProps) {
  const { gateway, chat, words, quotes, files: sending, editing = null, queue, isRunning } = props
  const theme = useTheme()
  useModel(words.model)
  const text = words.read()
  const files = useModel(attached).of(chat)
  const preparing = useModel(videos).of(chat)
  const ask = useModel(asks).of(chat)
  const isOnCall = useModel(calls).current !== null
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const { dictation, start: startDictation } = useDictation(gateway, props.profile, words)
  const { recorder, start: startNote } = useVoiceNotes(gateway, chat, props.profile)
  const [hold, setHold] = useState<Hold>('none')
  const [isTyping, setTyping] = useState(false)
  const [lines, setLines] = useState(1)
  const latest = useRef(props)
  latest.current = props

  const isDictating = dictation.isActive
  const isRecording = recorder.isRecording
  const opened = isDictating || isRecording || (props.opens === true && isTyping)
  const hasFiles = files.length > 0 || preparing.length > 0
  const hasNothingToSay = text.trim() === '' && !hasReplies(quotes)
  const pastesAsText = sending !== null && !editing && preparing.length === 0 && pastesGoAsText(files, isRunning, sending.canSend)
  // A message goes with every file it has.
  const canSubmit = !isDictating && !recorder.isSending && preparing.length === 0 && (pastesAsText ? props.canSend : hasFiles && !editing ? sending?.canSend === true : props.canSend && !hasNothingToSay)
  const isUploading = sending?.isUploading === true || recorder.isSending || dictation.sending !== null
  const { kind } = cornerButtons({
    isUploading,
    isRunning,
    // Pastes going as text are words: they steer a reply rather than wait for it.
    hasNothingToSay: hasNothingToSay && !pastesAsText,
    hasAttachments: hasFiles && !pastesAsText,
    dictating: isDictating,
    inCall: isOnCall,
    canQueue: queue !== null
  })

  // MARK: What's in the box

  const focus = () => input.current?.focus()
  const write = (next: string) => {
    const ms = stopwatch()
    const pasted = sending && !editing && !isDictating ? longPasteIn(words.read(), next) : null
    if (pasted !== null) {
      // A file of its own: the box stays as it was.
      attached.add(chat, [pastedText(pasted)])
      watch('paste.long', { characters: pasted.length })
      return announce('Long paste added as a file.')
    }
    words.write(next)
    dictation.boxChanged(next)
    typing.add('keys')
    requestAnimationFrame(() => typing.most('most_ms', ms()))
  }
  const menu = menuFor(text, { commands: props.commands.list, mentions: props.mentions ?? [], dismissedText: null })
  const pick = (item: Suggestion) => words.write(complete(text, item))
  // The list is the gateway's now, each time it opens: a skill switched on a moment ago shows.
  const isSlash = slashWord(text) !== null
  useEffect(() => {
    if (isSlash) latest.current.commands.load()
  }, [isSlash])

  // Asking to reply, or Edit, is for typing on.
  const asked = useRef(props.focusRequests)
  useEffect(() => {
    if (props.focusRequests !== asked.current) focus()
    asked.current = props.focusRequests
  }, [props.focusRequests])

  const given = props.prefill
  useEffect(() => {
    if (given.text === null) return
    const now = words.read()
    given.take()
    // Ahead of anything typed since, so neither is lost.
    words.write(now.trim() === '' || !given.ahead ? given.text : `${given.text}\n\n${now}`)
    focus()
    // Each is given once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [given.text])

  // MARK: Files

  const takesFiles = sending !== null
  useEffect(() => {
    if (!takesFiles) return
    const listener = pastes?.addListener('onPicture', ({ uri }) => attached.add(chat, [attachment(uri, `Image.${extensionOf(uri)}`)]))
    return () => listener?.remove()
  }, [chat, takesFiles])
  const add = (from: Source) => {
    if (!sending) return
    const { fileLimit, messageLimit, problem } = sending
    attachFrom(from, longestSeconds(fileLimit)).then(
      (found) => {
        attached.add(chat, found.files)
        for (const { name, load } of found.videos) videos.add(name, { chat, fileLimit, messageLimit, problem }, load)
      },
      (error: unknown) => sayProblem('Couldn’t add it', error instanceof Error ? error.message : String(error))
    )
  }
  const remove = (file: PhoneAttachment) => attached.remove(chat, new Set([file.id]))
  const tiles = {
    remove,
    markUp: (file: PhoneAttachment) => openMarkup(file, (marked) => attached.replace(chat, file.id, marked)),
    openPaste: (file: PhoneAttachment) =>
      openPaste(wordsIn(file), {
        save: (changed) => (changed === '' ? remove(file) : attached.replace(chat, file.id, pastedText(changed))),
        putBack: (changed) => {
          remove(file)
          words.write(puttingBack(words.read(), changed))
          focus()
        }
      })
  }

  // MARK: Sending

  const submit = async (queueing = false, keepsKeyboard = false) => {
    if (recorder.isRecording) return void recorder.finish()
    const box = latest.current
    const going = attached.of(chat)
    const typed = words.read()
    const message = quotedMessage(box.quotes, typed)
    const closes = !keepsKeyboard && Keyboard.isVisible()
    const send = (words: string) => (queueing && box.queue ? box.queue(words) : box.send(words))
    if (!box.editing) void noteMessaged(gateway, chat)
    watch('send.tap', { characters: message.length, files: going.length, quotes: box.quotes.length, running: box.isRunning, holds: !box.canSend, queued: queueing, edits: box.editing != null })
    if (box.files && going.length > 0 && !box.editing) {
      if (pastesGoAsText(going, box.isRunning, box.files.canSend)) {
        attached.remove(chat, new Set(going.map((file) => file.id)))
        words.write('')
        box.setQuotes([])
        send(await withPastes(message, going))
        return box.onSent(closes)
      }
      // Words and files leave together once every file is up; until then both stay here.
      if (closes) Keyboard.dismiss()
      const full = await recorder.message(pictureNotesMessage(message, going), going)
      if (!(await sendFiles(full, going, box.files.send))) return
      if (words.read() === typed) words.write('')
      // Quotes added while the files went up wait for the next message.
      latest.current.setQuotes(latest.current.quotes.filter((quote) => !box.quotes.some((sent) => isSameQuote(sent, quote))))
      attached.remove(chat, new Set(going.map((file) => file.id)))
      return box.onSent(false)
    }
    // Emptied before it goes: sending an edit ends it, and the box is then your draft's again.
    words.write('')
    send(message)
    box.setQuotes([])
    box.onSent(closes)
  }

  /** While it listens: once its last words are in. */
  const submitHeard = (queueing: boolean, keepsKeyboard: boolean) => {
    const ms = stopwatch()
    dictation.sendOnceHeard(queueing, () => {
      const isEmpty = words.read().trim() === '' && attached.of(chat).length === 0
      watch('talk.sent', { ms: ms(), empty: isEmpty })
      if (!isEmpty && latest.current.canSend) void submit(queueing, keepsKeyboard)
    })
  }
  /** Stop is for changing what was heard: the keys come back once the words are in. */
  const editsNext = useRef(false)
  useEffect(() => {
    if (isDictating) return
    if (editsNext.current && words.read().trim() !== '') focus()
    editsNext.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDictating])

  const canPress = canSubmit || (isDictating && props.canSend)
  /** `keepsKeyboard`: a hardware keyboard's Return, whose cursor stays for the next message. */
  const press = (queueing: boolean, keepsKeyboard = false) => {
    if (!canPress) {
      if (props.cantSend !== null) Alert.alert('It can’t be sent yet', props.cantSend)
      return
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    if (isDictating) submitHeard(queueing, keepsKeyboard)
    else void submit(queueing, keepsKeyboard)
  }
  const pressed = useRef({ press, menu, pick })
  pressed.current = { press, menu, pick }
  useEffect(() => {
    const listener = pastes?.addListener('onKey', ({ key }) => {
      if (!input.current?.isFocused()) return
      const { press, menu, pick } = pressed.current
      if (key === 'stop') {
        if (latest.current.isRunning) latest.current.stop()
      } else if (menu.length > 0) pick(menu[0]!)
      else press(false, true)
    })
    return () => listener?.remove()
  }, [])

  // MARK: The box

  const canRecordNote = sending?.takesVoiceNotes === true && !isOnCall && !isDictating && !editing && !VoiceNoteRecorder.hasNote(files)
  const ears = dictationEars()
  const [canScan, setCanScan] = useState(false)
  useEffect(() => void parts?.canScanDocuments().then(setCanScan), [])
  const [, redraw] = useState(0)
  const plus = useMemo<MenuEntry[]>(() => {
    const choice = (label: string, picture: string, onSelect: () => void): MenuEntry => ({ kind: 'item', label, icon: icon(picture), onSelect })
    const hear = (label: string, detail: string, own: typeof ears): MenuEntry => ({
      kind: 'item',
      label,
      detail,
      checked: ears === own,
      onSelect: () => {
        setDictationEars(own)
        redraw((count) => count + 1)
      }
    })
    return [
      ...(takesFiles
        ? [
            choice('Photo or Video', 'photo.on.rectangle', () => add('photos')),
            choice('Camera', 'camera', () => add('camera')),
            ...(canScan ? [choice('Scan Document', 'doc.viewfinder', () => add('scan'))] : []),
            choice('File', 'folder', () => add('files')),
            choice('Paste a Picture', 'doc.on.clipboard', () => add('paste')),
            ...(canRecordNote ? [choice('Record Voice Note', 'waveform', startNote)] : []),
            { kind: 'separator' } as const
          ]
        : []),
      { kind: 'sub', label: 'Dictate With', icon: icon('mic'), entries: [hear('This iPhone', 'What you say stays on it', 'phone'), hear(props.profile === null ? 'Hermes’s Speech' : 'The Bot’s Speech', 'Its own speech-to-text, on your gateway', 'gateway')] }
    ]
    // What it does is the same each time it's drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat, takesFiles, canScan, canRecordNote, ears, props.profile])

  const { state } = dictation
  const videoProblem = videos.problem(chat)
  const problem = state.kind === 'failed' || state.kind === 'denied' ? state.message : null
  const isLong = lines >= longDraftLines && !isDictating && !isRecording
  // The words follow iOS's text size and the buttons don't, so both are placed from the height one line has now.
  const line = lineHeight * useWindowDimensions().fontScale
  const space = Math.max(13, (leastHeight - line) / 2)
  const sized = ({ nativeEvent }: TextInputContentSizeChangeEvent) => setLines(Math.round((nativeEvent.contentSize.height - 2 * space) / line))
  const padded = { paddingTop: space, paddingBottom: space }
  const level = !opened && { bottom: (line + 2 * space - buttonSize) / 2 }
  // The mic is narrower than the plus: this far over, both look as far from their end of the box.
  const isMicAlone = kind === 'none' && !isOnCall && !isDictating && !isRecording
  const trailing = isRecording ? 1 : (isOnCall ? 0 : 1) + (kind === 'none' ? 0 : kind === 'queueAndSend' ? 2 : 1)

  return (
    <View style={styles.outer}>
      {menu.length > 0 && <Suggestions items={menu} pick={pick} />}
      <GlassView style={[styles.box, !isLiquidGlassAvailable() && { backgroundColor: theme.floating, borderColor: theme.border, borderWidth: 1 }]} isInteractive>
        {props.tray}
        {hasFiles && <AttachedFiles files={files} preparing={preparing} isSending={isUploading} notes={recorder} actions={tiles} />}
        {videoProblem !== null ? <Line danger clear={() => videos.dismissProblem(chat)}>{videoProblem}</Line> : preparing.length > 0 ? <Line>{preparing.length === 1 ? 'Preparing the video. Send once it’s ready.' : 'Preparing the videos. Send once they’re ready.'}</Line> : props.note ? <Line>{props.note}</Line> : hasFiles && isRunning && !pastesAsText && <Line>{queue ? 'These wait in the queue with your message, and go when the reply ends.' : 'Files go once the reply ends. Stop it to send them now.'}</Line>}
        {quotes.length > 0 && <QuoteChips quotes={quotes} asked={{ count: ask.count, index: ask.quote ? quotes.findIndex((quote) => isSameQuote(quote, ask.quote!)) : -1 }} onChange={props.setQuotes} />}
        {editing && (
          <View style={styles.editing}>
            <Symbol name="pencil" size={14} color={theme.secondary} />
            <Text style={{ flex: 1, color: theme.secondary, fontSize: 14, lineHeight: 19 }}>{editing.label}</Text>
            <PlainButton onPress={editing.stop} accessibilityRole="button" accessibilityLabel="Stop editing" hitSlop={12}>
              <Symbol name="xmark" size={12} color={theme.secondary} />
            </PlainButton>
          </View>
        )}
        {problem !== null && <Line danger clear={() => dictation.dismissProblem()} next={state.kind === 'denied' ? { title: 'Open Settings', run: () => void Linking.openSettings() } : dictation.retriable ? { title: 'Try Again', run: () => dictation.transcribeAgain() } : null}>{problem}</Line>}
        {recorder.problem !== null && <Line danger clear={() => recorder.dismissProblem()}>{recorder.problem}</Line>}
        <View>
          {isDictating && (
            <View style={styles.heard}>
              <TakeWords dictation={dictation} text={text} hold={hold} ears={ears} lineHeight={lineHeight} />
            </View>
          )}
          <TextInput
            ref={input}
            // What the phone's own part looks for (`modules/picture-paste`).
            testID="message-box"
            // The buttons sit over its margins: moving them wouldn't keep the keyboard if the field were made again.
            // For the same reason it's there, unseen, while you hold to talk.
            style={[styles.input, padded, { color: theme.ink }, isDictating ? styles.unseen : opened ? styles.wide : { marginLeft: buttonSize + 12, marginRight: trailing * (buttonSize + 6) + 8 }, isLong && styles.under]}
            accessibilityElementsHidden={isDictating}
            value={text}
            onChangeText={write}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
            onContentSizeChange={sized}
            placeholder={quotes.length > 0 ? 'Reply' : props.placeholder}
            placeholderTextColor={theme.secondary}
            multiline
          />
          {isLong && (
            <PlainButton onPress={() => openDraftEditor(words, () => ({ send: () => press(false), queue: latest.current.queue && latest.current.isRunning ? () => press(true) : null }))} accessibilityRole="button" accessibilityLabel="Expand Draft" accessibilityHint="Opens the draft in a larger editor" style={styles.expand}>
              <Symbol name="arrow.up.left.and.arrow.down.right" size={14} color={theme.secondary} />
            </PlainButton>
          )}
          <View testID="message-box-start" style={[styles.buttons, styles.leading, level]} pointerEvents="box-none">
            {isRecording ? (
              <RoundButton
                symbol="xmark"
                label="Discard voice note"
                size={15}
                onPress={() => {
                  recorder.cancel()
                  announce('Voice note discarded')
                }}
              />
            ) : isDictating ? (
              // A finger holding the mic can't press it.
              hold === 'none' && <RoundButton symbol="xmark" label="Cancel" hint="Discards what you said" size={14} isQuiet onPress={() => dictation.cancel()} />
            ) : (
              <Menu entries={plus} label="Add a File">
                <View style={styles.plus}>
                  <Symbol name="plus" size={20} color={theme.ink} />
                </View>
              </Menu>
            )}
          </View>
          {isRecording && (
            <View style={styles.recording} pointerEvents="none">
              <Recording recorder={recorder} />
            </View>
          )}
          {isDictating && (
            <View style={[styles.recording, { right: (hold === 'none' ? trailing : 1) * (buttonSize + 6) + 12 }]} pointerEvents="none">
              <TakeFill dictation={dictation} />
            </View>
          )}
          <View testID="message-box-end" style={[styles.buttons, styles.trailing, level, isMicAlone && styles.micAlone]} pointerEvents="box-none">
            {isRecording ? (
              <RoundButton symbol="stop.fill" size={13} label="Stop recording" fill={theme.danger} disabled={recorder.phase !== 'recording'} onPress={() => void recorder.finish()} />
            ) : (
              <>
                {!isOnCall && (
                  <TalkButton
                    isListening={dictation.isListening}
                    hold={hold}
                    accent={props.accent}
                    secondsLeft={dictation.secondsLeft}
                    onStart={startDictation}
                    onTap={() => Keyboard.dismiss()}
                    onStop={() => {
                      editsNext.current = true
                      dictation.stop()
                    }}
                    onSend={() => submitHeard(false, true)}
                    onCancel={() => dictation.cancel()}
                    onHold={setHold}
                  />
                )}
                {hold === 'none' && <SendButtons
                  kind={kind}
                  accent={props.accent}
                  canSend={canPress}
                  stopLabel={props.stopLabel}
                  stop={() => {
                    watch('stop.tap')
                    props.stop()
                  }}
                  send={() => press(false)}
                  queue={() => press(true)}
                />}
              </>
            )}
          </View>
        </View>
      </GlassView>
    </View>
  )
}

function Line({ children, danger = false, clear, next }: { children: ReactNode; danger?: boolean; clear?: () => void; next?: { title: string; run: () => void } | null }) {
  const theme = useTheme()
  return (
    <Text onPress={clear} accessibilityHint={clear ? 'Tap to clear' : undefined} style={[styles.line, { color: danger ? theme.danger : theme.secondary }]}>
      {children}
      {next && (
        <Text onPress={next.run} accessibilityRole="button" style={{ color: theme.ink, fontWeight: '600' }}>
          {`  ${next.title}`}
        </Text>
      )}
    </Text>
  )
}

const styles = StyleSheet.create({
  outer: { paddingHorizontal: 12 },
  box: { borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden' },
  heard: { paddingHorizontal: 16, paddingTop: 13, paddingBottom: 13, marginBottom: buttonSize + 8 },
  unseen: { position: 'absolute', left: 16, right: 16, top: 0, height: lineHeight + 26, opacity: 0 },
  line: { fontSize: 13, lineHeight: 18, paddingHorizontal: 16, paddingTop: 10 },
  editing: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  input: { fontSize: 18, lineHeight, maxHeight: 8 * lineHeight + 26 },
  wide: { marginLeft: 16, marginRight: 16, marginBottom: buttonSize + 8 },
  under: { paddingRight: 26 },
  expand: { position: 'absolute', right: 0, top: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  buttons: { position: 'absolute', bottom: 7, flexDirection: 'row', alignItems: 'center', gap: 6 },
  leading: { left: 7 },
  trailing: { right: 7 },
  micAlone: { right: 5 },
  plus: { width: buttonSize, height: buttonSize, alignItems: 'center', justifyContent: 'center' },
  recording: { position: 'absolute', bottom: 7, left: buttonSize + 18, right: buttonSize + 18, height: buttonSize, flexDirection: 'row', alignItems: 'center' }
})
