/**
 * Port of UsualUI/Thread/BranchesBar.swift.
 *
 * The git branches a chat and its helpers work in, above the message box once there's more than one
 * (Hermes 1.0), in the Advanced view only. A click lists each branch, its repo and who works there.
 * The folders are on the Hermes machine, so a branch's name can be copied but its folder can't be
 * opened.
 */
import { ChevronUp, GitBranch } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { registerAboveComposer } from '@/features/composer/accessories'
import { chatPreferences, useChatPreferences } from '@/features/settings/chatPreferences'
import { branchesSummary, branchWorkers, type ChatBranch, repoName } from '@/model/chat/threadBranches'
import type { ChatThread } from '@/model/chat/ChatThread'
import { useModel } from '@/model/observable'
import { cn } from '@/lib/utils'

export function BranchesBar({ thread }: { thread: ChatThread }) {
  useModel(thread)
  const { advancedView } = useChatPreferences()
  const [open, setOpen] = useState(false)
  if (!advancedView || !thread.showsBranches) return null
  const summary = branchesSummary(thread.branches.length)
  return (
    <section aria-label="Branches" className={cn('flex flex-col rounded-[17px] bg-floating pr-2 pl-3.5 shadow-float', open && 'pb-1')}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={summary}
        aria-description="Shows each branch and who works on it"
        onClick={() => setOpen(!open)}
        className="flex min-h-[34px] cursor-pointer items-center gap-2 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span aria-hidden="true" className="flex w-4 shrink-0 justify-center">
          <GitBranch className="size-3.5 text-secondary-ink" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink">{summary}</span>
        <ChevronUp aria-hidden="true" className={cn('size-3 shrink-0 text-secondary-ink transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className="flex flex-col">
          {thread.branches.map((branch) => (
            <BranchRow key={branch.path} branch={branch} />
          ))}
        </ul>
      )}
    </section>
  )
}

/** One checkout: its branch, its repo and who works there, and Copy Branch Name. */
function BranchRow({ branch }: { branch: ChatBranch }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  const name = branch.branch
  return (
    <li className="flex items-baseline gap-2 border-t border-border py-2 pr-1.5">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn('truncate text-[12.5px]', name === undefined ? 'text-secondary-ink' : 'font-mono text-ink')}>{name ?? 'Detached'}</span>
        <span className="line-clamp-2 text-[12px] text-secondary-ink">
          {repoName(branch)} · {branchWorkers(branch)}
        </span>
      </span>
      {name !== undefined && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={copied ? 'Copied' : `Copy ${name}`}
              onClick={() => void navigator.clipboard?.writeText(name).then(() => setCopied(true))}
              className="shrink-0 cursor-pointer rounded-md px-1.5 py-1 text-[12px] font-semibold text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {copied ? 'Copied' : 'Copy Branch Name'}
            </button>
          </TooltipTrigger>
          <TooltipContent>Copies the branch name, to check it out on another computer.</TooltipContent>
        </Tooltip>
      )}
    </li>
  )
}

// Branches are the Advanced view's: after background commands, before side questions.
registerAboveComposer({
  id: 'branches',
  order: 37,
  shows: ({ thread }) => chatPreferences.advancedView && thread.showsBranches,
  // Opened in one chat, it stays closed in the next.
  render: ({ thread, contact }) => <BranchesBar key={contact.id} thread={thread} />
})
