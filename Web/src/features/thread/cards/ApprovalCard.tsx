/** Port of UsualUI/Thread/ApprovalCard.swift: the Bot asking to run a command, answered right in the chat. */
import { SquareTerminal } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useShell } from '@/features/shell/ShellContext'
import type { ApprovalChoice } from '@/model/chat/prompts'
import { CardButton, CardCode, CardNote, CardSurface, CardTitle } from '@/features/thread/cards/Card'

const titles: Record<ApprovalChoice, string> = { once: 'Allow once', session: 'Allow in this chat', always: 'Always allow', deny: 'Deny' }

/** What a choice covers, from Hermes: `session` approves the command's kind for this session, `always` adds it to the Bot's allow list for every session. */
function explanation(choice: ApprovalChoice, agentName: string): string {
  switch (choice) {
    case 'once':
      return 'Runs this command this time only.'
    case 'session':
      return 'Allows commands like this one for the rest of this chat.'
    case 'always':
      return `Allows commands like this one in every chat with ${agentName}, from now on.`
    case 'deny':
      return `Doesn’t run it. ${agentName} is told and carries on.`
  }
}

/** Allows more than this one command. */
const isWider = (choice: ApprovalChoice) => choice === 'always' || choice === 'session'

function scopes(offered: readonly ApprovalChoice[], agentName: string): string {
  if (offered.includes('session') && offered.includes('always')) {
    return `“Allow in this chat” covers commands like this one until the chat ends; “Always allow” covers them in every chat with ${agentName}.`
  }
  return offered.includes('always') ? `“Always allow” covers commands like this one in every chat with ${agentName}.` : '“Allow in this chat” covers commands like this one until the chat ends.'
}

export function ApprovalCard({
  command,
  description,
  choices,
  agentName,
  title,
  onAnswer,
  disabled = false
}: {
  command: string
  description?: string
  choices: readonly ApprovalChoice[]
  agentName: string
  /** Rooms say which member asks. */
  title?: string
  onAnswer: (choice: ApprovalChoice) => void
  disabled?: boolean
}) {
  const { isPhone } = useShell()
  // Leading to trailing in a row: the wider allows, then Deny and Allow once, the default.
  const order = (['always', 'session', 'deny', 'once'] as const).filter((choice) => choices.includes(choice))
  const button = (choice: ApprovalChoice, fill = false) => (
    <Tooltip key={choice}>
      <TooltipTrigger asChild>
        <CardButton prominent={choice === 'once'} fill={fill} disabled={disabled} onClick={() => onAnswer(choice)}>
          {titles[choice]}
        </CardButton>
      </TooltipTrigger>
      <TooltipContent>{explanation(choice, agentName)}</TooltipContent>
    </Tooltip>
  )
  return (
    <CardSurface label={`${agentName} wants to run ${command}`}>
      <CardTitle icon={SquareTerminal}>{title ?? `${agentName} wants to run a command`}</CardTitle>
      <CardCode>{command}</CardCode>
      {description && <CardNote>{description}</CardNote>}
      {isPhone ? (
        <>
          {/* Too narrow for a row: full-width buttons, Allow once on top and Always allow at the bottom, furthest from it. */}
          <div className="flex flex-col gap-2 pt-1">{[...order].reverse().map((choice) => button(choice, true))}</div>
          {/* No pointer for a tooltip, so what the wider allows cover is said here. */}
          {order.some(isWider) && (
            <p className="text-[12.5px] text-secondary-ink" aria-hidden="true">
              {scopes(choices, agentName)}
            </p>
          )}
        </>
      ) : (
        // As in a Mac dialog: Deny beside the default, the wider allows apart at the leading end, so Always allow is never one slip from Deny.
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {order.filter(isWider).map((choice) => button(choice))}
          <span className="min-w-4 flex-1" />
          {order.filter((choice) => !isWider(choice)).map((choice) => button(choice))}
        </div>
      )}
      {disabled && <CardNote>Reconnecting to the gateway. You can answer once it’s back.</CardNote>}
    </CardSurface>
  )
}
