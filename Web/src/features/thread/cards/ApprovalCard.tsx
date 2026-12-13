/**
 * Port of UsualUI/Thread/ApprovalCard.swift: the Bot asking to run a command, or in a sandbox to open
 * a folder or reach a site, answered right in the chat or room. Allow once is the default: filled, and
 * what Return does while the message box is empty. The Simple view leads with what a command does in
 * plain words, keeps the command behind Show Command, and offers Don't allow and Allow once, with the
 * wider allows in More.
 */
import { Folder, Globe, SquareTerminal } from 'lucide-react'
import { useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useShell } from '@/features/shell/ShellContext'
import { type ApprovalKind, plainDescription } from '@/model/chat/approvalWords'
import type { ApprovalChoice } from '@/model/chat/prompts'
import { CardButton, CardCode, CardNote, CardSurface, CardTitle } from '@/features/thread/cards/Card'

/** What the card shows of an approval: a chat's `ApprovalPrompt`, or a room member's. */
export interface ApprovalShown {
  command: string
  description: string
  choices: readonly ApprovalChoice[]
  kind?: ApprovalKind
  readWrite?: boolean
}

const titles: Record<ApprovalChoice, string> = { once: 'Allow once', session: 'Allow in this chat', always: 'Always allow', deny: 'Don’t allow' }

/** The key that picks a choice while its card waits and the message box is empty: only the two safe answers, so a stray digit never allows more than this once. */
export const approvalKeys: Partial<Record<string, ApprovalChoice>> = { Enter: 'once', '1': 'once', '2': 'deny' }

/** What `approval` asks for, as its card and the "Waiting on you" rows say it. */
export function approvalHeading(approval: Pick<ApprovalShown, 'kind' | 'readWrite'>, agentName: string): string {
  switch (approval.kind ?? 'command') {
    case 'folder':
      return approval.readWrite ? `${agentName} wants to read and change a folder` : `${agentName} wants to read a folder`
    case 'site':
      return `${agentName} wants to reach a site`
    default:
      return `${agentName} wants to run a command`
  }
}

/** What a choice covers, from Hermes. On a folder or site, `once` lasts until the sandbox is switched off and `always` saves the rule. */
function explanation(choice: ApprovalChoice, kind: ApprovalKind, agentName: string): string {
  const command = kind === 'command'
  switch (choice) {
    case 'once':
      return command ? 'Runs this command this time only.' : 'Allows it until the sandbox is switched off.'
    case 'session':
      return command ? 'Allows commands like this one for the rest of this chat.' : 'Allows it for the rest of this chat.'
    case 'always':
      return command ? `Allows commands like this one in every chat with ${agentName}, from now on.` : `Saves it as a rule for ${agentName}, from now on.`
    case 'deny':
      return `Doesn’t run it. ${agentName} is told and carries on.`
  }
}

/** The line under the buttons for a choice that covers more than this once. */
function scope(choice: ApprovalChoice, kind: ApprovalKind, agentName: string): string | null {
  const command = kind === 'command'
  switch (choice) {
    case 'session':
      return command ? '“Allow in this chat” covers commands like this one until the chat ends.' : '“Allow in this chat” covers it until the chat ends.'
    case 'always':
      return command ? `“Always allow” covers commands like this one in every chat with ${agentName}.` : `“Always allow” saves it as a rule for ${agentName}.`
    case 'once':
      return command ? null : '“Allow once” lasts until the sandbox is switched off.'
    default:
      return null
  }
}

/** Allows more than this one command. */
const isWider = (choice: ApprovalChoice) => choice === 'always' || choice === 'session'

const icons = { command: SquareTerminal, folder: Folder, site: Globe }

export function ApprovalCard({
  approval,
  agentName,
  onAnswer,
  showsKeys = false,
  disabled = false
}: {
  approval: ApprovalShown
  agentName: string
  onAnswer: (choice: ApprovalChoice) => void
  /** This card takes the message box's keys, so its buttons show them. */
  showsKeys?: boolean
  disabled?: boolean
}) {
  const { isPhone } = useShell()
  const { advancedView } = useChatPreferences()
  const [showsCommand, setShowsCommand] = useState(false)
  const kind = approval.kind ?? 'command'
  const heading = approvalHeading(approval, agentName)
  const words = plainDescription({ kind, command: approval.command, description: approval.description })
  // Leading to trailing in a row: the wider allows, then Don't allow and Allow once, the default.
  const order = (['always', 'session', 'deny', 'once'] as const).filter((choice) => approval.choices.includes(choice))
  const keys = showsKeys && !isPhone

  const button = (choice: ApprovalChoice, fill = false) => (
    <Tooltip key={choice}>
      <TooltipTrigger asChild>
        <CardButton prominent={choice === 'once'} fill={fill} disabled={disabled} onClick={() => onAnswer(choice)} aria-description={explanation(choice, kind, agentName)}>
          {titles[choice]}
          {/* Return for the default and 2 for Don't allow; 1 also allows once. The wider allows take no key. */}
          {keys && (choice === 'once' || choice === 'deny') && (
            <span aria-hidden="true" className="font-mono opacity-55">
              {choice === 'once' ? '↩' : '2'}
            </span>
          )}
        </CardButton>
      </TooltipTrigger>
      <TooltipContent>{explanation(choice, kind, agentName)}</TooltipContent>
    </Tooltip>
  )

  const command = <CardCode>{approval.command}</CardCode>

  const advanced = (
    <>
      {command}
      {approval.description && <CardNote>{approval.description}</CardNote>}
      {isPhone ? (
        // Too narrow for a row: full-width buttons, Allow once on top and Always allow at the bottom, furthest from it.
        <div className="flex flex-col gap-2 pt-1">{[...order].reverse().map((choice) => button(choice, true))}</div>
      ) : (
        // As in a Mac dialog: Don't allow beside the default, the wider allows apart at the leading end, so Always allow is never one slip from it.
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {order.filter(isWider).map((choice) => button(choice))}
          <span className="min-w-4 flex-1" />
          {/* Together, so a narrow card wraps the pair to the trailing end rather than leave the default alone. */}
          <div className="ml-auto flex gap-2">{order.filter((choice) => !isWider(choice)).map((choice) => button(choice))}</div>
        </div>
      )}
      {/* What each wider allow covers, on every layout. Each button's description says the same. */}
      <div aria-hidden="true" className="flex flex-col gap-0.5">
        {[...order].reverse().flatMap((choice) => {
          const line = scope(choice, kind, agentName)
          return line ? [<p key={choice} className="text-[12.5px] text-secondary-ink">{line}</p>] : []
        })}
      </div>
    </>
  )

  const answers = (['deny', 'once'] as const).filter((choice) => approval.choices.includes(choice))
  const wider = order.filter(isWider).reverse()
  const more = wider.length > 0 && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <CardButton disabled={disabled} aria-description="Allows more than this once" className={isPhone ? 'w-full' : undefined}>
          More
        </CardButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-80">
        {wider.map((choice) => (
          <DropdownMenuItem key={choice} onSelect={() => onAnswer(choice)} className="flex-col items-start gap-0.5">
            <span className="text-[13px] font-medium">{titles[choice]}</span>
            <span className="text-[12px] text-secondary-ink">{explanation(choice, kind, agentName)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const simple = (
    <>
      {/* A folder or site shows its path or host, which reads as one. */}
      {kind !== 'command' && command}
      {words && <p className="text-[14px] text-ink">{words}</p>}
      {kind === 'command' && (
        <>
          {showsCommand && command}
          <button type="button" onClick={() => setShowsCommand(!showsCommand)} aria-expanded={showsCommand} className="w-fit cursor-pointer rounded-md text-[12.5px] text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
            {showsCommand ? 'Hide Command' : 'Show Command'}
          </button>
        </>
      )}
      {isPhone ? (
        // The two answers side by side, full width, and More under them.
        <div className="flex flex-col gap-2 pt-1">
          {/* A grid, so the two share the width: a full-width button doesn't shrink in a row. */}
          <div className="grid grid-cols-2 gap-2">{answers.map((choice) => button(choice, true))}</div>
          {more}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {more}
          <span className="min-w-4 flex-1" />
          {answers.map((choice) => button(choice))}
        </div>
      )}
    </>
  )

  return (
    <CardSurface label={`${heading}: ${advancedView ? approval.command : words}`}>
      <CardTitle icon={icons[kind]}>{heading}</CardTitle>
      {advancedView ? advanced : simple}
      {disabled && <CardNote>Reconnecting to the gateway. You can answer once it’s back.</CardNote>}
    </CardSurface>
  )
}
