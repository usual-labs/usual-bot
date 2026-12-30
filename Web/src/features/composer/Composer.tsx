/**
 * The message box under a chat with one Bot, and (through `RoomComposer`) under a room. The chat's model,
 * thinking and context are in the Bot's profile (ChatModelSection). Return sends. While the Bot works, a
 * message steers it, or waits in the queue above the box for the reply to end, and the empty box's button
 * stops it. Files go with a message between turns, or wait with it in the queue.
 *
 * It brings its own margins (20 px at the sides and below; 12 px on a phone, above the home bar), so
 * put it flush under the conversation.
 */
import { useEffect, useRef, useState } from 'react'
import { botAccent } from '@/features/composer/accent'
import { composerAccessories } from '@/features/composer/accessories'
import { ChatDropZone } from '@/features/composer/ChatDropZone'
import { type ComposerBar, ComposerBars, ComposerFloor, composerFrameRoom } from '@/features/composer/ComposerBars'
import { composerShown, type ComposerState, useComposerState } from '@/features/composer/composerState'
import { ConnectionNotice, useConnectionNoticed } from '@/features/composer/ConnectionNotice'
import { MessageBox } from '@/features/composer/MessageBox'
import { composerPlaceholder } from '@/features/composer/placeholder'
import { QueuedMessages } from '@/features/composer/QueuedMessages'
import { RewindConfirmation } from '@/features/composer/RewindConfirmation'
import { editingLabel } from '@/features/composer/rewind'
import { RoomComposer } from '@/features/composer/RoomComposer'
import { StopFailedBar } from '@/features/composer/StopFailedBar'
import { ReplyToWords } from '@/features/composer/ReplyToWords'
import '@/features/composer/ChatModelSection'
import { StatusCapsule } from '@/features/status/ChatStatus'
import { runningList } from '@/features/status/runningList'
import { useShell } from '@/features/shell/ShellContext'
import { useShortcut } from '@/features/shell/useShortcuts'
import { usePlanLimitShown } from '@/features/usage/dismissedLimits'
import { PlanLimitNotice } from '@/features/usage/PlanLimits'
import { CallTray } from '@/features/voice/CallTray'
import { currentCall } from '@/features/voice/currentCall'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import { isGoalGoing } from '@/model/chat/chatStatus'
import { isPasted } from '@/model/chat/pastedText'
import { needsConfirmation } from '@/model/chat/threadEdit'
import { isRestartCommand } from '@/model/chat/threadRestart'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import type { DraftEntry } from '@/model/drafts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useDraft, useGateway, useThread } from '@/model/react'
import { roomIdOf } from '@/model/rooms/room'
import { isSideChatId } from '@/model/sideChats/sideChat'
import { useLabs } from '@/model/settings/labs'
import { chatWarningText } from '@/model/usage/planLimit'

export function Composer({ gatewayId, contactId }: { gatewayId: string; contactId: string }) {
  // The box for this chat is the one on screen: the chat before it lets go of its files and edit.
  useEffect(() => composerShown(gatewayId, contactId), [gatewayId, contactId])
  return (
    <ComposerFrame>
      {roomIdOf(contactId) !== null ? <RoomComposer gatewayId={gatewayId} contactId={contactId} /> : <ChatComposer gatewayId={gatewayId} contactId={contactId} />}
    </ComposerFrame>
  )
}

/**
 * The column the box sits in: as wide as the conversation's, with the box's own margins. In a wide
 * window as far from the bottom edge as the sidebar's buttons (`--window-foot`), and the room above as
 * `composerFrameRoom` says.
 */
export function ComposerFrame({ children }: { children: React.ReactNode }) {
  const { isPhone } = useShell()
  return (
    // What shows of the chat in the frame's own room is the chat's to click.
    <div className={cn('pointer-events-none relative w-full shrink-0', isPhone ? 'px-3 pb-[max(8px,env(safe-area-inset-bottom))]' : 'px-5 pb-(--window-foot)', composerFrameRoom(isPhone))}>
      <ComposerFloor />
      <div className="pointer-events-auto relative mx-auto flex w-full max-w-[var(--column-max)] flex-col gap-1.5">{children}</div>
    </div>
  )
}

function ChatComposer({ gatewayId, contactId }: { gatewayId: string; contactId: string }) {
  const gateway = useGateway(gatewayId)
  const thread = useThread(contactId)
  const draft = useDraft(contactId)
  const contact = gateway?.contact(contactId) ?? null
  const { statusPlace, clearBox } = useLabs()
  const list = useModel(runningList)
  /** The chat whose goal you opened from the capsule, which holds it otherwise. */
  const [goalOf, setGoalOf] = useState<string | null>(null)
  if (!gateway || !thread || !draft || !contact) return null
  const hasCapsule = statusPlace === 'capsule'
  const showsGoal = clearBox ? list.chat === contactId : goalOf === contactId
  const showGoal = (shows: boolean) => (clearBox ? runningList.show(shows ? contactId : null) : setGoalOf(shows ? contactId : null))
  return (
    <>
      {hasCapsule && <StatusCapsule key={contactId} gateway={gateway} chat={contactId} thread={thread} showsGoal={showsGoal} toggleGoal={() => showGoal(!showsGoal)} />}
      {/* The box waits for the chat to load. */}
      {thread.phase === 'ready' && <ChatBox gateway={gateway} thread={thread} draft={draft} contact={contact} goal={!hasCapsule ? 'bar' : showsGoal ? 'opened' : 'inCapsule'} />}
    </>
  )
}

/** Words for why an edit can't go yet, or what it removes. */
function editLabel(thread: ChatThread, item: TranscriptItem): string {
  const isLast = item.id === thread.lastSent?.id
  return (isLast ? null : thread.rewindUnavailable) ?? editingLabel(thread.rewindCost(item))
}

/** `goal`: a goal that's going has its bar, has it opened, or is in the status capsule. */
function ChatBox({ gateway, thread, draft, contact, goal }: { gateway: GatewayModel; thread: ChatThread; draft: DraftEntry; contact: Contact; goal: 'bar' | 'opened' | 'inCapsule' }) {
  const shell = useShell()
  const composer = useComposerState(gateway.id, contact.id)
  const { clearBox } = useLabs()
  const call = useModel(currentCall)
  const agentName = contact.name
  const edited = composer.editing === null ? null : (thread.state.items.find((item) => item.id === composer.editing) ?? null)
  const running = thread.state.isRunning
  const isSide = isSideChatId(contact.id)
  const [focusMet] = useState(() => (isSide ? composer.focusMet : 0))
  useEffect(() => {
    composer.focusMet = composer.focusRequests
  }, [composer, composer.focusRequests])

  useChatLoading(thread)
  useEditEnds(thread, composer, edited)

  // A queued message you edit puts its files back beside its text.
  const returned = thread.returnedAttachments
  useEffect(() => {
    if (returned.length === 0) return
    composer.addAttachments(returned)
    thread.returnedAttachments = []
  }, [returned, composer, thread])

  useShortcut('stopReply', () => thread.stop(), running)

  const send = (text: string) => {
    if (!edited) {
      composer.stopEditing()
      return thread.sendFromBox(text)
    }
    const cost = thread.canRewind ? thread.rewindCost(edited) : null
    if (!cost) {
      if (edited.id === thread.lastSent?.id) {
        // A reply that started meanwhile can't be undone under it; the text goes as a new message.
        composer.stopEditing()
        thread.sendFromBox(text)
      } else {
        // Steering the reply with words meant for an earlier point would make no sense: the edit
        // waits, and the box says for what.
        composer.setEditText(text)
      }
      return
    }
    if (needsConfirmation(cost)) {
      // The box emptied as it sent; the text stays until you've said yes.
      composer.setEditText(text)
      composer.askRewind({ request: { kind: 'edit', item: edited, text }, cost })
      return
    }
    composer.stopEditing()
    void thread.editMessage(edited, text)
  }

  const approval = thread.approvals[0]
  const placeholder = composerPlaceholder(thread, agentName, isSide)
  // With a goal at work, the box's Stop ends only the reply: the goal bar's Stop Goal ends the goal.
  const stopLabel = thread.goalPhase === 'working' ? 'Stop the reply, not the goal' : `Stop ${agentName}`
  // Offline or reconnecting, a message waits in the chat and goes once it's back (`threadOutbox.ts`).
  const cantSend = thread.canSend || thread.canHold ? null : `${agentName}’s chat is reconnecting. What you wrote stays here; send it once it’s back.`
  const warning = thread.planLimitWarning
  const editing = composer.editing !== null

  // The goal, the queue, background work and notices float above the box (`ComposerBar`).
  const bars: ComposerBar[] = []
  const connectionNoticed = useConnectionNoticed(gateway.linkState)
  const planLimitShown = usePlanLimitShown(warning)
  if (connectionNoticed) {
    bars.push({
      key: 'connection',
      kind: 'connection',
      node: <ConnectionNotice state={gateway.linkState} subject={`${agentName}’s chat`} asOf={thread.detachedAt} onRetry={() => gateway.reconnect()} />
    })
  }
  if (planLimitShown && warning) {
    const switchable = thread.modelSwitchUnavailable === null
    const text = chatWarningText(warning, agentName, Date.now(), { switchable, onFallback: thread.state.isReplyingOnFallback })
    bars.push({ key: 'planLimit', kind: 'planLimit', node: <PlanLimitNotice warning={warning} text={text} switching={switchable ? { thread, contact } : null} /> })
  }
  const accessoryProps = { gateway, contact, thread }
  for (const accessory of composerAccessories()) {
    if (accessory.shows && !accessory.shows(accessoryProps)) continue
    const isGoal = accessory.id === 'goal' && isGoalGoing(thread.goalPhase)
    if (isGoal && goal === 'inCapsule') continue
    bars.push({ key: accessory.id, kind: accessory.kind?.(accessoryProps) ?? accessory.id, node: <accessory.render {...accessoryProps} opened={isGoal && goal === 'opened'} /> })
  }
  // What you wrote offline shows in the chat instead (`OutboxBubbles`).
  if (thread.queuedOnGateway.length > 0) bars.push({ key: 'queue', kind: 'queue', node: <QueuedMessages thread={thread} /> })
  if (thread.stopFailure !== null) bars.push({ key: 'stopFailed', kind: 'stopFailed', node: <StopFailedBar thread={thread} /> })

  return (
    <>
      <ChatDropZone enabled onDrop={(intake) => composer.take(intake)} />
      <ReplyToWords composer={composer} drafts={gateway.drafts} author={agentName} />
      {composerAccessories().map((accessory) => accessory.watch && <accessory.watch key={`${accessory.id}-watch`} {...accessoryProps} />)}
      {/* Settings › Labs has them in the chat, its header and the chat list instead (`chatPlaces.ts`). */}
      <ComposerBars bars={clearBox ? [] : bars} phone={shell.isPhone} chatId={contact.id} />
      {(thread.canHold || thread.outbox.length > 0) && composer.attachments.some((file) => !isPasted(file.name)) && (
        // Long pastes alone go as their text, which can wait (`pastesGoAsText`).
        // Files go up to the gateway before their message, so they can't wait with it, nor go ahead of what does.
        <p className="px-3.5 text-[12px] text-secondary-ink">
          {thread.canHold ? 'Files stay here until you’re connected.' : 'Files go after the queued messages.'}
        </p>
      )}
      <MessageBox
        conversation={contact.id}
        gatewayId={gateway.id}
        text={editing ? composer.editText : draft.text}
        onText={(text) => (editing ? composer.setEditText(text) : draft.setText(text))}
        placeholder={placeholder}
        isRunning={running}
        canSend={thread.canSend || thread.canHold}
        cantSend={cantSend}
        stopLabel={stopLabel}
        accent={botAccent(gateway.sideChats.ownerOf(contact.id), contact.tint)}
        attaching={{
          attachments: composer.attachments,
          add: (files) => composer.addAttachments(files),
          take: (intake) => composer.take(intake),
          notice: composer.notice,
          clearNotice: () => composer.setNotice(null),
          remove: (attachment) => composer.removeAttachment(attachment.id),
          update: (attachment) => composer.replaceAttachment(attachment),
          canSend: thread.takesAttachments,
          isUploading: thread.isUploading,
          takesVoiceNotes: true,
          send: (text, files) => thread.sendWithAttachments(text, files),
          sent: (files) => composer.sent(files)
        }}
        quotes={draft.quotes}
        onQuotes={(quotes) => draft.setQuotes(quotes)}
        editing={edited ? { label: editLabel(thread, edited), stop: () => composer.stopEditing() } : null}
        inCall={shell.calling !== null}
        tray={call.session && call.contactId === contact.id ? <CallTray key={call.contactId} session={call.session} contact={contact} phone={shell.isPhone} onEnd={shell.endCall} /> : null}
        transcriptionContactId={contact.id}
        commands={{ list: thread.commands, load: () => void thread.loadCommands() }}
        prefill={{ text: thread.prefill, take: () => (thread.prefill = null), ahead: !editing }}
        isChat
        // An edit replaces the message and what follows it; it isn't one to queue.
        queue={thread.canQueue && !editing ? (text) => (isRestartCommand(text) ? thread.sendFromBox(text) : thread.enqueue(text)) : null}
        send={send}
        stop={() => thread.stop()}
        focusRequests={composer.focusRequests - focusMet}
        phone={shell.isPhone}
        approvalKeys={approval && !editing ? { choices: approval.choices, answer: (choice) => thread.answerApproval(approval, choice) } : null}
      />
      <RewindConfirmation composer={composer} thread={thread} agentName={agentName} />
    </>
  )
}

/**
 * The model catalog, with its subscription limits, and the context numbers, once the chat is live;
 * the limits again when a reply ends, as it used some of the subscription.
 */
function useChatLoading(thread: ChatThread) {
  const attached = thread.isAttached
  useEffect(() => {
    if (!attached) return
    let cancelled = false
    let retry: ReturnType<typeof setTimeout> | undefined
    void Promise.all([thread.loadModels(), thread.loadUsage()]).then(() => {
      // Hermes fetches subscription limits in the background the first time it's asked.
      if (cancelled || thread.hasPlanLimits) return
      retry = setTimeout(() => void thread.loadModels(), 10_000)
    })
    return () => {
      cancelled = true
      clearTimeout(retry)
    }
  }, [thread, attached])

  const running = thread.state.isRunning
  const wasRunning = useRef(running)
  useEffect(() => {
    if (wasRunning.current && !running) void thread.refreshPlanLimits()
    wasRunning.current = running
  }, [thread, running])
}

/** An edit ends when its message goes, or the chat is loaded again: item IDs start over with each copy of it. */
function useEditEnds(thread: ChatThread, composer: ComposerState, edited: TranscriptItem | null) {
  const load = thread.transcriptLoad
  const shownLoad = useRef(load)
  useEffect(() => {
    if (load === shownLoad.current) return
    shownLoad.current = load
    composer.stopEditing()
  }, [load, composer])
  const gone = composer.editing !== null && edited === null
  useEffect(() => {
    if (gone) composer.stopEditing()
  }, [gone, composer])
}
