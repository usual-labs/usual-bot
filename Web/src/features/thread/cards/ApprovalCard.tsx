/**
 * The Bot asking to run a command, or in a sandbox to open a folder or reach a site, answered right in the
 * chat or room. Allow once is the default: filled, and what Return does while the message box is empty. It
 * leads with what a command does in plain words and keeps the command behind Show Command, as many people
 * can't read one. The wider allows are in More.
 */
import { Folder, Globe, SquareTerminal } from 'lucide-react'
import { useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useShell } from '@/features/shell/ShellContext'
import { approvalHeading, type ApprovalKind, plainDescription } from '@/model/chat/approvalWords'
import type { ApprovalChoice } from '@/model/chat/prompts'
import { CardButton, CardCode, CardNote, CardSurface, CardTitle } from '@/features/thread/cards/Card'
import { approvalExplanation, approvalTitles } from '@/features/thread/cards/cardWords'

/** What the card shows of an approval: a chat's `ApprovalPrompt`, or a room member's. */
export interface ApprovalShown {
  command: string
  description: string
  choices: readonly ApprovalChoice[]
  kind?: ApprovalKind
  readWrite?: boolean
}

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
  const [showsCommand, setShowsCommand] = useState(false)
  const kind = approval.kind ?? 'command'
  const heading = approvalHeading(approval, agentName)
  const words = plainDescription({ kind, command: approval.command, description: approval.description })
  const keys = showsKeys && !isPhone

  const button = (choice: ApprovalChoice, fill = false) => (
    <Tooltip key={choice}>
      <TooltipTrigger asChild>
        <CardButton prominent={choice === 'once'} fill={fill} disabled={disabled} onClick={() => onAnswer(choice)} aria-description={approvalExplanation(choice, kind, agentName)}>
          {approvalTitles[choice]}
          {/* Return for the default and 2 for Don't allow; 1 also allows once. The wider allows take no key. */}
          {keys && (choice === 'once' || choice === 'deny') && (
            <span aria-hidden="true" className="font-mono opacity-55">
              {choice === 'once' ? '↩' : '2'}
            </span>
          )}
        </CardButton>
      </TooltipTrigger>
      <TooltipContent>{approvalExplanation(choice, kind, agentName)}</TooltipContent>
    </Tooltip>
  )

  const command = <CardCode>{approval.command}</CardCode>

  const answers = (['deny', 'once'] as const).filter((choice) => approval.choices.includes(choice))
  const wider = (['session', 'always'] as const).filter((choice) => approval.choices.includes(choice))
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
            <span className="text-[13px] font-medium">{approvalTitles[choice]}</span>
            <span className="text-[12px] text-secondary-ink">{approvalExplanation(choice, kind, agentName)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <CardSurface label={`${heading}: ${words}`}>
      <CardTitle icon={icons[kind]}>{heading}</CardTitle>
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
      {disabled && <CardNote>Reconnecting. Answer once it’s back.</CardNote>}
    </CardSurface>
  )
}
