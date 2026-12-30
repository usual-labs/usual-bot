/** A Bot's message box, and what floats over it. */
import { useEffect, useRef } from 'react'
import { botAccent } from '@/features/composer/accent'
import { type ComposerState, useComposerState } from '@/features/composer/composerState'
import { composerPlaceholder } from '@/features/composer/placeholder'
import { editingLabel, rewindCancelLabel, rewindConfirmLabel, rewindMessage, rewindTitle } from '@/features/composer/rewind'
import { sizeLimit } from '@/model/chat/attachment'
import type { ChatThread } from '@/model/chat/ChatThread'
import { isPasted } from '@/model/chat/pastedText'
import { needsConfirmation } from '@/model/chat/threadEdit'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useLabs } from '@/model/settings/labs'
import { calls } from '../call/current'
import { CallTray } from '../call/CallTray'
import { usePlace } from '../chat/place'
import { confirm } from '../kit/dialogs'
import { attached, onPhone } from './attached'
import { BarStrip } from './bars/Bar'
import { useChatBars } from './bars/chatBars'
import { ComputerReadiness } from './bars/ComputerAsk'
import { Box } from './Box'
import { draftText, editText } from './boxText'

export function ChatBox({ onSent, showsGoal }: { onSent: (closesKeyboard: boolean) => void; showsGoal: boolean }) {
  const { gateway, contact, thread } = usePlace()
  // It waits for the chat to load: what's sent goes after what's there.
  if (!thread || thread.phase !== 'ready') return null
  return <Ready gateway={gateway} contact={contact} thread={thread} onSent={onSent} showsGoal={showsGoal} />
}

function Ready({ gateway, contact, thread, onSent, showsGoal }: { gateway: GatewayModel; contact: Contact; thread: ChatThread; showsGoal: boolean; onSent: (closesKeyboard: boolean) => void }) {
  const { id, name } = contact
  const composer = useComposerState(gateway.id, id)
  const draft = useModel(gateway.drafts.entry(id))
  const files = useModel(attached).of(id)
  const bars = useChatBars(gateway, contact, thread, showsGoal)
  const { clearBox } = useLabs()
  const { current } = useModel(calls)
  const call = calls.isWith(gateway.id, id) ? current : null
  const isEditing = composer.editing !== null
  const edited = isEditing ? (thread.state.items.find((item) => item.id === composer.editing) ?? null) : null
  const { isRunning } = thread.state
  useChatLoading(thread)
  useEditEnds(thread, composer, edited)
  useRewindQuestion(thread, composer, name)

  // A queued message you edit puts its files back beside its text.
  const returned = thread.returnedAttachments
  useEffect(() => {
    if (returned.length === 0) return
    attached.add(id, onPhone(returned))
    thread.returnedAttachments = []
  }, [returned, id, thread])

  const send = (words: string) => {
    if (!edited) {
      composer.stopEditing()
      return thread.send(words)
    }
    const cost = thread.canRewind ? thread.rewindCost(edited) : null
    if (!cost && edited.id === thread.lastSent?.id) {
      // A reply that started meanwhile can't be undone under it; the words go as a new message.
      composer.stopEditing()
      return thread.send(words)
    }
    // The box emptied as it sent; the words stay until you've said yes. Without a cost the edit
    // waits: steering the reply with words meant for an earlier point would make no sense.
    if (!cost) return composer.setEditText(words)
    if (needsConfirmation(cost)) {
      composer.setEditText(words)
      return composer.askRewind({ request: { kind: 'edit', item: edited, text: words }, cost })
    }
    composer.stopEditing()
    void thread.editMessage(edited, words)
  }

  // Files go up before their message, so they can't wait with it, nor go ahead of what does. Pastes go as their text, which can.
  const holdsFiles = (thread.canHold || thread.outbox.length > 0) && files.some((file) => !isPasted(file.name))
  return (
    <>
      <ComputerReadiness gateway={gateway} contact={contact} thread={thread} />
      {/* Settings › Labs has them in the chat, its top and the chat list instead (`chatPlaces.ts`). */}
      <BarStrip bars={clearBox ? [] : bars} />
      <Box
        gateway={gateway}
        chat={id}
        profile={profileOf(contact)}
        words={isEditing ? editText(id, composer) : draftText(id, draft)}
        quotes={draft.quotes}
        setQuotes={(quotes) => draft.setQuotes(quotes)}
        placeholder={composerPlaceholder(thread, name)}
        accent={botAccent(id, contact.tint)}
        isRunning={isRunning}
        // Offline or reconnecting, a message waits in the chat and goes once it's back.
        canSend={thread.canSend || thread.canHold}
        cantSend={thread.canSend || thread.canHold ? null : `${name}’s chat is reconnecting. What you wrote stays here; send it once it’s back.`}
        note={holdsFiles ? (thread.canHold ? 'Files can’t wait to send. They stay here until you’re connected.' : 'Files go once the messages waiting in the chat have sent.') : null}
        // With a goal at work, this ends only the reply: the goal's own bar ends the goal.
        stopLabel={thread.goalPhase === 'working' ? 'Stop this reply. The goal carries on.' : `Stop ${name}`}
        stop={() => thread.stop()}
        send={send}
        // An edit replaces the message and what follows it; it isn't one to queue.
        queue={thread.canQueue && !isEditing ? (words) => thread.enqueue(words) : null}
        files={{ canSend: thread.takesAttachments, isUploading: thread.isUploading, takesVoiceNotes: true, fileLimit: sizeLimit({ name: '' }), send: (words, going) => thread.sendWithAttachments(words, going) }}
        editing={edited ? { label: (edited.id === thread.lastSent?.id ? null : thread.rewindUnavailable) ?? editingLabel(thread.rewindCost(edited)), stop: () => composer.stopEditing() } : null}
        commands={{ list: thread.commands, load: () => void thread.loadCommands() }}
        prefill={{ text: thread.prefill, take: () => (thread.prefill = null), ahead: !isEditing }}
        focusRequests={composer.focusRequests}
        tray={call && <CallTray session={call.session} contact={contact} onEnd={() => calls.hangUp()} />}
        opens
        onSent={onSent}
      />
    </>
  )
}

/** The models, with the subscription's limits, and the context's size once the chat is live; the limits again after each reply, which used some. */
function useChatLoading(thread: ChatThread) {
  const { isAttached } = thread
  useEffect(() => {
    if (!isAttached) return
    let isGone = false
    let again: ReturnType<typeof setTimeout> | undefined
    void Promise.all([thread.loadModels(), thread.loadUsage()]).then(() => {
      // Hermes fetches the limits in the background the first time it's asked.
      if (!isGone && !thread.hasPlanLimits) again = setTimeout(() => void thread.loadModels(), 10_000)
    })
    return () => {
      isGone = true
      clearTimeout(again)
    }
  }, [thread, isAttached])
  const { isRunning } = thread.state
  const wasRunning = useRef(isRunning)
  useEffect(() => {
    if (wasRunning.current && !isRunning) void thread.refreshPlanLimits()
    wasRunning.current = isRunning
  }, [thread, isRunning])
}

/** An edit ends when its message goes, or the chat is loaded again: items are numbered afresh. */
function useEditEnds(thread: ChatThread, composer: ComposerState, edited: TranscriptItem | null) {
  const load = thread.transcriptLoad
  const shown = useRef(load)
  const isGone = composer.editing !== null && edited === null
  useEffect(() => {
    if (load !== shown.current || isGone) composer.stopEditing()
    shown.current = load
  }, [load, isGone, composer])
}

/** An edit or Try Again that takes more than the last exchange asks first. */
function useRewindQuestion(thread: ChatThread, composer: ComposerState, name: string) {
  const asked = composer.rewind
  useEffect(() => {
    if (!asked) return
    void confirm({ title: rewindTitle(asked), message: rewindMessage(asked, name), action: rewindConfirmLabel(asked), cancel: rewindCancelLabel(asked), destructive: true }).then((isYes) => {
      if (composer.rewind !== asked) return
      if (isYes) composer.confirmRewind(thread)
      else composer.cancelRewind()
    })
    // Once for each question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked])
}
