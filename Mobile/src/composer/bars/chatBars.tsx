/** What floats over a chat's message box now, each once: `BarStrip` decides which shows. */
import type { ComposerBar } from '@/features/composer/ComposerBars'
import { useConnectionNoticed } from '@/features/composer/ConnectionNotice'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { usePlanLimitShown } from '@/features/usage/dismissedLimits'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { chatWarningText } from '@/model/usage/planLimit'
import { openAllowed } from '../../profile/AllowedPage'
import { openModels } from '../../profile/ModelPage'
import { conjunction } from '../../kit/words'
import { Bar, BarAction, BarIcon } from './Bar'
import { ComputerAsk } from './ComputerAsk'
import { GoalBar } from './Goal'
import { ConnectionBar, PlanLimitBar } from './Notices'
import { Queue } from './Queue'
import { SideQuestions } from './SideQuestions'
import { BranchesBar, ProcessesBar } from './Work'

export function useChatBars(gateway: GatewayModel, contact: Contact, thread: ChatThread): ComposerBar[] {
  const { advancedView } = useChatPreferences()
  const isUnreachable = useConnectionNoticed(gateway.linkState)
  const limit = thread.planLimitWarning
  const showsLimit = usePlanLimitShown(limit)
  const { name } = contact
  const { goal, goalPhase, backgroundTasks, runningProcesses, sideQuestions, stopFailure, allowedInChat } = thread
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
  if (runningProcesses.length > 0) add('processes', <ProcessesBar thread={thread} processes={runningProcesses} isPlain={!advancedView} />)
  if (advancedView && thread.showsBranches) add('branches', <BranchesBar branches={thread.branches} />)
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
  // Simple shows no commands, so neither does this.
  if (advancedView && allowedInChat.length > 0 && !thread.hidesAllowedLine) {
    add(
      'allowed',
      <Bar lead={{ symbol: 'checkmark.shield' }} words={`Allowed in this chat: ${conjunction(allowedInChat.map((command) => `“${command}”`))} and commands like it`}>
        <BarAction title="Show" label="Show What You’ve Allowed" onPress={() => openAllowed(gateway, contact.id)} />
        <BarIcon symbol="xmark" label="Hide" hint="Hides this line. What you allowed stays allowed, and listed." onPress={() => thread.hideAllowedInChat()} />
      </Bar>
    )
  }
  return bars
}
