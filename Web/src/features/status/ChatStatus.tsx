/**
 * What a Bot is doing, besides the line under its name: a row at the end of the chat, or the capsule over
 * the message box that Settings › Labs has instead. The capsule floats in the room
 * over the box and moves nothing. The row comes and goes as a message does.
 */
import { CircleAlert, CircleDashed, Hourglass, Loader2, Target, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { useConnectionNoticed } from '@/features/composer/ConnectionNotice'
import { useShellNavigation } from '@/features/shell/navigation'
import { runningList } from '@/features/status/runningList'
import { useChatStatus, useRowStatus, useStatusTime } from '@/features/status/useChatStatus'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type ChatStatusAction, type ChatStatusKind, isGoalGoing, statusActionWords } from '@/model/chat/chatStatus'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useLabs } from '@/model/settings/labs'

/** Each state's own shape, so colour is never the only difference. A window you aren't using holds them still (`.window-inactive`). */
function StatusSymbol({ kind }: { kind: ChatStatusKind }) {
  switch (kind) {
    case 'working':
      return <span className="size-3.5 rounded-full border-2 border-online border-t-transparent motion-safe:animate-spin" />
    case 'typing':
      return (
        <span className="flex gap-[3px]">
          {[0, 200, 400].map((delay) => (
            <span key={delay} className="size-[5px] rounded-full bg-online motion-safe:animate-pulse" style={{ animationDelay: `${delay}ms`, animationDuration: '1.2s' }} />
          ))}
        </span>
      )
    case 'goal':
      return <Target className="size-4 text-online" />
    case 'goalWaiting':
      return <Hourglass className="size-3.5 text-secondary-ink" />
    case 'background':
      return <CircleDashed className="size-4 text-online motion-safe:animate-spin" style={{ animationDuration: '8s' }} />
    case 'needsYou':
      return <CircleAlert className="size-4" />
    case 'connecting':
      return <Loader2 className="size-3.5 text-secondary-ink motion-safe:animate-spin" />
    case 'noNetwork':
      return <WifiOff className="size-3.5 text-secondary-ink" />
  }
}

const words = 'flex select-none min-w-0 items-center gap-2 text-[13px] leading-5 whitespace-nowrap'

function StatusWords({ kind, text, detail }: { kind: ChatStatusKind; text: string; detail: string | null }) {
  return (
    <>
      <span aria-hidden="true" className="flex min-w-4 shrink-0 items-center justify-center">
        <StatusSymbol kind={kind} />
      </span>
      <span className="truncate font-medium">{text}</span>
      {detail && <span className={cn('shrink-0 tabular-nums', kind !== 'needsYou' && 'text-secondary-ink')}>{detail}</span>}
    </>
  )
}

function useStatusAction(thread: ChatThread, chat: string): (action: ChatStatusAction) => void {
  const navigation = useShellNavigation()
  const { clearBox } = useLabs()
  return (action) => {
    if (action === 'stopReply') thread.stop()
    else if (action === 'stopGoal') thread.stopGoal()
    else if (action === 'showRunning' && clearBox) runningList.show(chat)
    // What runs is first on its profile.
    else if (action === 'showRunning') navigation.openProfile()
    else document.querySelector('[data-waiting-cards]')?.closest('[data-row]')?.scrollIntoView({ block: 'center' })
  }
}

function ActionButton({ action, disabled, onPress }: { action: ChatStatusAction; disabled?: boolean; onPress: () => void }) {
  const { title, spoken } = statusActionWords[action]
  return (
    <button type="button" aria-label={spoken} disabled={disabled} onClick={onPress} className="shrink-0 rounded-full px-2 py-0.5 text-[13px] leading-5 font-medium outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50">
      {title}
    </button>
  )
}

/**
 * Over the message box and its bars, with the one thing to do about it. A goal that's going is in here
 * instead of in its bar, which a click on the words opens.
 */
export function StatusCapsule({ gateway, chat, thread, showsGoal, toggleGoal }: { gateway: GatewayModel; chat: string; thread: ChatThread; showsGoal: boolean; toggleGoal: () => void }) {
  const now = useChatStatus(gateway, thread)
  const run = useStatusAction(thread, chat)
  // The strip above the box says more, and has Retry.
  const { clearBox } = useLabs()
  const isNoticed = useConnectionNoticed(gateway.linkState)
  const isSaid = isNoticed && !clearBox
  const status = now && !(isSaid && (now.status.kind === 'noNetwork' || now.status.kind === 'connecting')) ? now.status : null
  const hasGoal = status !== null && status.aside !== null && isGoalGoing(thread.goalPhase)
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-full z-10 mb-1.5 flex justify-center">
      {/* Always there, so a screen reader hears it change; the time isn't news. */}
      <span role="status" className="sr-only">
        {status?.words}
      </span>
      {now && status && (
        <div
          data-slot="status-capsule"
          data-status={status.kind}
          className={cn('row-fill pointer-events-auto flex h-[30px] max-w-full items-center rounded-full border pr-1 pl-3 shadow-float', status.kind === 'needsYou' ? 'border-needs-you-ink/40 bg-needs-you-fill text-needs-you-ink' : 'border-border bg-floating text-ink', status.action === null && 'pr-3')}
        >
          {hasGoal ? (
            <button type="button" data-row-button="" aria-label={now.spoken} aria-description="Shows or hides the goal" aria-expanded={showsGoal} onClick={toggleGoal} className={cn(words, 'rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50')}>
              <StatusWords kind={status.kind} text={status.words} detail={now.detail} />
            </button>
          ) : (
            <span role="img" aria-label={now.spoken} className={words}>
              <StatusWords kind={status.kind} text={status.words} detail={now.detail} />
            </span>
          )}
          {status.action && <ActionButton action={status.action} disabled={status.action === 'stopGoal' && !thread.canChangeGoal} onPress={() => run(status.action!)} />}
        </div>
      )}
    </div>
  )
}

/**
 * Whether the row comes or goes by itself, and so slides. With something else in the same step, as when the reply
 * takes its place, it's there or gone at once: sliding after that would move the chat twice.
 */
function useMovesAlone(isShown: boolean, others: string): boolean {
  const [was, setWas] = useState({ isShown, others, moves: false })
  if (was.isShown !== isShown || was.others !== others) setWas({ isShown, others, moves: was.isShown === isShown ? was.moves : was.others === others })
  return was.moves
}

/**
 * After the last message, where the Bot's next one goes. It takes no room at rest. The room over it is its own, not
 * the gap between rows (`Transcript` takes that back), so all of it opens and closes.
 */
export function StatusRow({ gateway, contact, thread }: { gateway: GatewayModel; contact: Contact; thread: ChatThread }) {
  const shown = useStatusTime(useRowStatus(gateway, thread))
  const run = useStatusAction(thread, contact.id)
  const moves = useMovesAlone(shown !== null, `${thread.state.items.length}|${thread.needsYou}`)
  const kind = shown?.status.kind
  return (
    <div data-slot="status-row" data-status={kind} className={cn(shown ? 'h-12 phone:h-13' : 'h-0', moves && 'transition-[height] duration-200 ease-out motion-reduce:transition-none')}>
      {/* Losing the gateway is said aloud. A reply isn't: it's news once it's here. */}
      <span role="status" className="sr-only">
        {kind === 'noNetwork' || kind === 'connecting' ? shown?.status.words : null}
      </span>
      {shown && (
        <div className="flex h-12 items-center gap-2.5 pt-3 phone:h-13 phone:pt-4">
          <ContactAvatar contact={contact} members={[]} size={28} showsStatus={false} />
          <span className={cn('flex h-9 min-w-0 items-center gap-1 rounded-[18px] border px-3.5 text-ink', kind === 'background' || kind === 'noNetwork' || kind === 'connecting' ? 'border-dashed border-secondary-ink/45' : 'border-transparent bg-bubble')}>
            <span role="img" aria-label={shown.spoken} className={words}>
              <StatusWords kind={shown.status.kind} text={shown.status.words} detail={shown.detail} />
            </span>
            {shown.status.action === 'showRunning' && <ActionButton action="showRunning" onPress={() => run('showRunning')} />}
          </span>
        </div>
      )}
    </div>
  )
}
