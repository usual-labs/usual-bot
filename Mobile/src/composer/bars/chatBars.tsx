/** What floats over a chat's message box now, each once: `BarStrip` decides which shows. */
import type { ComposerBar } from '@/features/composer/ComposerBars'
import { usePlanLimitShown } from '@/features/usage/dismissedLimits'
import type { ChatThread } from '@/model/chat/ChatThread'
import { isGoalGoing } from '@/model/chat/chatStatus'
import { backgroundWork } from '@/model/chat/runningWork'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useLabs } from '@/model/settings/labs'
import { chatWarningText } from '@/model/usage/planLimit'
import { openModels } from '../../profile/ModelPage'
import { Bar, BarAction } from './Bar'
import { ComputerAsk } from './ComputerAsk'
import { GoalBar } from './Goal'
import { ConnectionBar, PlanLimitBar } from './Notices'
import { Queue } from './Queue'
import { SideQuestions } from './SideQuestions'
import { useUnreachable } from './useUnreachable'
import { WorkBar } from './Work'

/** `showsGoal`: you opened the goal from the status capsule, which holds it otherwise. */
export function useChatBars(gateway: GatewayModel, contact: Contact, thread: ChatThread, showsGoal: boolean): ComposerBar[] {
  const { statusPlace, liveScreen } = useLabs()
  const isUnreachable = useUnreachable(gateway.linkState)
  const limit = thread.planLimitWarning
  const showsLimit = usePlanLimitShown(limit)
  const { name } = contact
  const { goal, goalPhase, backgroundTasks, sideQuestions, stopFailure } = thread
  const work = backgroundWork(thread)
  const bars: ComposerBar[] = []
  const add = (kind: string, node: ComposerBar['node']) => bars.push({ key: kind, kind, node })

  // With the screen in the chat, the ask is on its card there (`LiveScreen`).
  if (thread.computerAsk && !liveScreen) add('computerAsk', <ComputerAsk gateway={gateway} contact={contact} thread={thread} />)
  if (isUnreachable) add('connection', <ConnectionBar gateway={gateway} subject={`${name}’s chat`} asOf={thread.detachedAt} />)
  if (showsLimit && limit) add('planLimit', <PlanLimitBar warning={limit} words={chatWarningText(limit, name)} switchModel={thread.model && thread.modelSwitchUnavailable === null ? () => openModels(gateway, contact.id, thread) : undefined} />)
  const isInCapsule = statusPlace === 'capsule' && isGoalGoing(goalPhase)
  if (goal && goalPhase && (!isInCapsule || showsGoal)) add('goal', <GoalBar thread={thread} goal={goal} phase={goalPhase} name={name} startsOpen={isInCapsule} />)
  if (backgroundTasks.length > 0) {
    const names = backgroundTasks.map((task) => task.task)
    add('backgroundTasks', <Bar lead="busy" words={names.length > 1 ? `${names.length} tasks working in the background: ${names.join(' · ')}` : `Working in the background: ${names[0]}`} lines={2} />)
  }
  // Labs' capsule and row say it, and open the Bot's page, which has Stop.
  if (work && statusPlace === 'name') add('processes', <WorkBar thread={thread} work={work} />)
  // An answer to read goes near the top.
  if (sideQuestions.length > 0) add(sideQuestions.some(({ answer }) => answer.kind !== 'waiting') ? 'sideQuestionAnswered' : 'sideQuestions', <SideQuestions thread={thread} />)
  // What you wrote offline is in the chat instead.
  if (thread.queuedOnGateway.length > 0) add('queue', <Queue thread={thread} />)
  if (stopFailure !== null) {
    add(
      'stopFailed',
      <Bar lead={{ symbol: 'exclamationmark.circle' }} words={`Couldn’t stop the reply: ${stopFailure}`}>
        <BarAction title="Retry" label="Retry Stop" hint="Asks Hermes again to stop the reply" disabled={!thread.canSend} onPress={() => thread.stop()} />
      </Bar>
    )
  }
  return bars
}
