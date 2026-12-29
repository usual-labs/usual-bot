/** What floats over a chat's message box now, each once: `BarStrip` decides which shows. */
import type { ComposerBar } from '@/features/composer/ComposerBars'
import { usePlanLimitShown } from '@/features/usage/dismissedLimits'
import type { ChatThread } from '@/model/chat/ChatThread'
import { backgroundWork } from '@/model/chat/runningWork'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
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

export function useChatBars(gateway: GatewayModel, contact: Contact, thread: ChatThread): ComposerBar[] {
  const isUnreachable = useUnreachable(gateway.linkState)
  const limit = thread.planLimitWarning
  const showsLimit = usePlanLimitShown(limit)
  const { name } = contact
  const { goal, goalPhase, backgroundTasks, sideQuestions, stopFailure } = thread
  const work = backgroundWork(thread)
  const bars: ComposerBar[] = []
  const add = (kind: string, node: ComposerBar['node']) => bars.push({ key: kind, kind, node })

  if (thread.computerAsk) add('computerAsk', <ComputerAsk gateway={gateway} contact={contact} thread={thread} />)
  if (isUnreachable) add('connection', <ConnectionBar gateway={gateway} subject={`${name}’s chat`} asOf={thread.detachedAt} />)
  if (showsLimit && limit) add('planLimit', <PlanLimitBar warning={limit} words={chatWarningText(limit, name)} switchModel={thread.model && thread.modelSwitchUnavailable === null ? () => openModels(gateway, contact.id, thread) : undefined} />)
  if (goal && goalPhase) add('goal', <GoalBar thread={thread} goal={goal} phase={goalPhase} name={name} />)
  if (backgroundTasks.length > 0) {
    const names = backgroundTasks.map((task) => task.task)
    add('backgroundTasks', <Bar lead="busy" words={names.length > 1 ? `${names.length} tasks working in the background: ${names.join(' · ')}` : `Working in the background: ${names[0]}`} lines={2} />)
  }
  if (work) add('processes', <WorkBar thread={thread} work={work} />)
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
