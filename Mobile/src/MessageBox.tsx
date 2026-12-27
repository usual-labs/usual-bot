import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import * as Haptics from 'expo-haptics'
import { type ComponentRef, useEffect, useRef, useState } from 'react'
import { ActionSheetIOS, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { extensionOf } from '@/features/files/fileKind'
import { hasReplies, quotedMessage } from '@/features/composer/quotes'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { DraftEntry } from '@/model/drafts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { safeWords, stopwatch, Tally, watch } from '@/model/watch/watch'
import { native as pastes } from '../modules/picture-paste'
import { attached } from './composer/attached'
import { AttachedFiles } from './composer/AttachedFiles'
import { attachFrom, attachment } from './composer/attach'
import { type Hold, TalkButton } from './composer/TalkButton'
import { dictationEars, setDictationEars, useDictation } from './composer/useDictation'
import { type Asked, QuoteChips } from './QuoteChips'
import { Symbol } from './Symbol'
import { useTheme } from './theme'
import { staying } from './watch/recorder'

/** How long a letter took from the key to the box, the worst of each few seconds. */
const typing = new Tally('box.typed', 5_000)

/** The message box: it grows with what you write, takes files and speech, and its button sends, or stops a reply. */
export function MessageBox({ name, gateway, profile, thread, draft, asked, onSent }: { name: string; gateway: GatewayModel; profile: string; thread: ChatThread; draft: DraftEntry; asked: Asked; onSent: () => void }) {
  const theme = useTheme()
  const chat = thread.contactId
  const { text, quotes } = useModel(draft)
  const files = useModel(attached).of(chat)
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const { dictation, start } = useDictation(gateway, profile, draft)
  const [hold, setHold] = useState<Hold>('none')
  const [isSending, setSending] = useState(false)
  const setText = (words: string) => {
    const ms = stopwatch()
    draft.setText(words)
    dictation.boxChanged(words)
    typing.add('keys')
    requestAnimationFrame(() => typing.most('most_ms', ms()))
  }
  // Offline, what you send waits here and goes once the chat is back. Files need the gateway now.
  const hasWords = text.trim() !== '' || hasReplies(quotes)
  const takesFiles = thread.state.isRunning ? thread.takesAttachments : thread.canSendAttachments
  const canSend = !isSending && !dictation.holdsSending && (files.length > 0 ? takesFiles : hasWords && (thread.canSend || thread.canHold))
  const stops = thread.state.isRunning && !hasWords && files.length === 0

  // Asking to reply is for typing on.
  useEffect(() => {
    if (asked.count > 0) input.current?.focus()
  }, [asked])
  useEffect(() => {
    const listener = pastes?.addListener('onPicture', ({ uri }) => attached.add(chat, [attachment(uri, `Image.${extensionOf(uri)}`)]))
    return () => listener?.remove()
  }, [chat])

  const send = async () => {
    const words = quotedMessage(draft.quotes, draft.text)
    const going = attached.of(chat)
    watch('send.tap', { characters: words.length, files: going.length, quotes: draft.quotes.length, running: thread.state.isRunning, holds: !thread.canSend })
    if (going.length === 0) {
      thread.send(words)
      draft.setText('')
      draft.setQuotes([])
      return onSent()
    }
    setSending(true)
    const ms = stopwatch()
    // Leaving the app mid-upload gets it iOS's extra time.
    const isSent = await staying('upload', () => thread.sendWithAttachments(words, [...going])).catch((error: unknown) => {
      watch('problem.upload', { words: safeWords(error) })
      return false
    })
    watch('upload.done', { files: going.length, kb: Math.round(going.reduce((sum, file) => sum + file.data.size, 0) / 1024), ms: ms(), sent: isSent })
    setSending(false)
    if (!isSent) return
    attached.remove(chat, new Set(going.map((file) => file.id)))
    draft.setText('')
    draft.setQuotes([])
    onSent()
  }

  const press = () => {
    if (stops) {
      watch('stop.tap')
      return thread.stop()
    }
    if (!canSend) return
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    void send()
  }

  /** Let go of the talk button: it goes once its last words are in. */
  const sendSpoken = () => {
    const ms = stopwatch()
    dictation.stop()
    const wait = setInterval(() => {
      if (dictation.isActive) return
      clearInterval(wait)
      const isEmpty = draft.text.trim() === ''
      watch('talk.sent', { ms: ms(), empty: isEmpty })
      if (!isEmpty && (thread.canSend || thread.canHold)) void send()
    }, 30)
  }

  const showMenu = () => {
    const choices = [
      { title: 'Photo or Video', from: 'photos' },
      { title: 'Camera', from: 'camera' },
      { title: 'File', from: 'files' },
      { title: 'Paste a Picture', from: 'paste' }
    ] as const
    const ears = dictationEars()
    ActionSheetIOS.showActionSheetWithOptions({ options: [...choices.map(({ title }) => title), ears === 'phone' ? 'Dictate With the Bot’s Speech' : 'Dictate on This iPhone', 'Cancel'], cancelButtonIndex: choices.length + 1 }, (index) => {
      const choice = choices[index]
      if (choice) {
        attachFrom(choice.from).then(
          (found) => attached.add(chat, found),
          (error: unknown) => {
            watch('problem.attach', { from: choice.from, words: safeWords(error) })
            Alert.alert('Couldn’t add it', error instanceof Error ? error.message : String(error))
          }
        )
      } else if (index === choices.length) setDictationEars(ears === 'phone' ? 'gateway' : 'phone')
    })
  }

  const { state } = dictation
  const problem = state.kind === 'failed' || state.kind === 'denied' ? state.message : null
  const caption = hold === 'away' ? 'Let go to cancel' : hold === 'talking' ? 'Let go to send. Slide away to cancel.' : state.kind === 'transcribing' ? 'Finishing the words…' : 'Listening. Tap the button to stop.'
  return (
    <View style={styles.outer}>
      <GlassView style={[styles.box, !isLiquidGlassAvailable() && { backgroundColor: theme.floating, borderColor: theme.border, borderWidth: 1 }]} isInteractive>
        {files.length > 0 && <AttachedFiles files={files} isSending={isSending} onRemove={(id) => attached.remove(chat, new Set([id]))} />}
        {quotes.length > 0 && <QuoteChips quotes={quotes} asked={asked} onChange={(kept) => draft.setQuotes(kept)} />}
        {dictation.isActive && (
          <View style={styles.talk} accessibilityLiveRegion="polite">
            <Text style={{ flex: 1, color: hold === 'away' ? theme.danger : theme.secondary, fontSize: 13 }}>{caption}</Text>
            <View style={styles.levels} accessible={false}>
              {[...Array<number>(18).fill(0), ...dictation.levels].slice(-18).map((level, index) => (
                <View key={index} style={{ width: 3, borderRadius: 1.5, height: 3 + 19 * level, backgroundColor: theme.ink }} />
              ))}
            </View>
          </View>
        )}
        {problem !== null && (
          <Text onPress={() => dictation.dismissProblem()} accessibilityHint="Tap to clear" style={[styles.problem, { color: theme.danger }]}>
            {problem}
          </Text>
        )}
        <View style={styles.row}>
          <Pressable onPress={showMenu} accessibilityRole="button" accessibilityLabel="Add a File" hitSlop={6} style={styles.button}>
            <Symbol name="plus" size={20} color={theme.ink} />
          </Pressable>
          <TextInput
            ref={input}
            style={[styles.input, { color: theme.ink }]}
            value={text}
            onChangeText={setText}
            placeholder={quotes.length > 0 ? 'Reply…' : thread.questionTheBoxAnswers ? `Answer ${name}` : `Message ${name}`}
            placeholderTextColor={theme.secondary}
            multiline
          />
          {!isSending && (
            <TalkButton
              isListening={dictation.isListening}
              onStart={() => {
                const isOn = start()
                if (!isOn) Alert.alert('You’re on a call', 'Dictation waits until it ends.')
                return isOn
              }}
              onStop={() => dictation.stop()}
              onSend={sendSpoken}
              onCancel={() => dictation.cancel()}
              onHold={setHold}
            />
          )}
          <Pressable
            onPress={press}
            disabled={!canSend && !stops}
            accessibilityRole="button"
            accessibilityLabel={stops ? 'Stop' : 'Send'}
            hitSlop={6}
            style={[styles.button, { backgroundColor: theme.ink, opacity: canSend || stops ? 1 : 0.25 }]}
          >
            <Text style={[styles.symbol, { color: theme.pane }]}>{stops ? '■' : '↑'}</Text>
          </Pressable>
        </View>
      </GlassView>
    </View>
  )
}

const styles = StyleSheet.create({
  outer: { paddingHorizontal: 12 },
  box: { borderRadius: 24, overflow: 'hidden' },
  talk: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 12 },
  levels: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 22 },
  problem: { fontSize: 13, lineHeight: 18, paddingHorizontal: 16, paddingTop: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, paddingHorizontal: 7 },
  input: { flex: 1, fontSize: 17, lineHeight: 22, maxHeight: 180, paddingTop: 13, paddingBottom: 13, paddingLeft: 4 },
  button: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginVertical: 7 },
  symbol: { fontSize: 18, fontWeight: '700' }
})
