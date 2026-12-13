/**
 * Port of UsualUI/Thread/TurnFailureCard.swift: a turn that ended without a whole reply
 * (`TurnFailure`). What happened in plain words, Hermes's own words under it, one button, and the
 * error code to copy. It stands where the turn's notice is, until something follows it; ✕ leaves the
 * notice. A reply you stopped keeps its "Stopped" line, with Carry On.
 *
 * The web has no Model page, so Set Up Model stands as Try Again, and Sign In Again and Update Key
 * open Hermes's own settings on the gateway in a new tab.
 */
import { Clock, Copy, CreditCard, Cpu, TextQuote, TriangleAlert, UserX, X, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ModelList, useModelPicking } from '@/features/composer/ModelPicker'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import { useModel } from '@/model/observable'
import { type FailureAction, failureAction, failureErrorCode, failureHint, failureTitle, limitTime, type TurnFailure } from '@/model/chat/turnFailure'
import { CardButton, CardSurface } from '@/features/thread/cards/Card'
import { NoticeLine } from '@/features/thread/FoldedLines'

const symbols: Record<TurnFailure['reason']['kind'], LucideIcon> = {
  signIn: UserX,
  billing: CreditCard,
  limit: Clock,
  model: Cpu,
  noModel: Cpu,
  cutOff: TextQuote,
  stopped: TextQuote,
  other: TriangleAlert
}

export function TurnFailureCard({ thread, failure, contact }: { thread: ChatThread; failure: TurnFailure; contact: Contact }) {
  useModel(thread)
  const agentName = contact.name
  const carryOn = (prominent: boolean) => (
    <CardButton prominent={prominent} disabled={!thread.canSend || thread.state.isRunning} onClick={() => thread.carryOn()} aria-description={`Asks ${agentName} to go on from where the reply stopped`}>
      Carry On
    </CardButton>
  )
  if (failure.reason.kind === 'stopped') {
    return (
      <div className="flex w-full flex-col items-center gap-1.5">
        <NoticeLine text="Stopped" />
        {carryOn(false)}
      </div>
    )
  }
  const title = failureTitle(failure) ?? `${agentName} couldn’t reply.`
  const detail = failure.detail !== null && failure.detail !== title ? failure.detail : null
  const page = thread.hermesPage(failure)
  const hint = failureHint(failure, page !== null)
  const code = failureErrorCode(failure)
  const Icon = symbols[failure.reason.kind]
  return (
    <CardSurface label={title}>
      <div className="flex items-start gap-2">
        <h3 className="flex min-w-0 flex-1 items-start gap-2 text-[13.5px] font-semibold text-ink">
          <Icon className="mt-0.5 size-4 shrink-0 text-needs-you-ink" aria-hidden="true" />
          <span className="min-w-0">{title}</span>
        </h3>
        <button
          type="button"
          onClick={() => thread.dismissFailure()}
          aria-label="Dismiss"
          className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-secondary-ink outline-none hover:bg-ink/8 hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      {detail && <p className="line-clamp-[8] text-[12.5px] text-secondary-ink select-text">{detail}</p>}
      {hint && <p className="text-[13px] text-ink">{hint}</p>}
      <ActionRow thread={thread} failure={failure} contact={contact} page={page} carryOn={carryOn} />
      {code && <ErrorCodeLine code={code} />}
    </CardSurface>
  )
}

function ActionRow({ thread, failure, contact, page, carryOn }: { thread: ChatThread; failure: TurnFailure; contact: Contact; page: string | null; carryOn: (prominent: boolean) => React.ReactNode }) {
  if (thread.retryAt !== null) {
    return (
      <div className="flex items-center gap-2">
        <span className="flex flex-1 items-center gap-1.5 text-[13px] text-secondary-ink">
          <Clock className="size-3.5 shrink-0" aria-hidden="true" />
          Trying again at {limitTime(thread.retryAt)}
        </span>
        <CardButton onClick={() => thread.cancelRetryAtReset()} aria-description="Doesn’t try again by itself">
          Cancel
        </CardButton>
      </div>
    )
  }
  const action = failureAction(failure)
  if (!action) return null
  const unavailable = thread.failureActionUnavailable
  const button = <ActionButton thread={thread} action={action} contact={contact} page={page} carryOn={carryOn} disabled={unavailable !== null} />
  if (unavailable === null) return <div className="flex">{button}</div>
  return (
    <div className="flex">
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0}>{button}</span>
        </TooltipTrigger>
        <TooltipContent>{unavailable}</TooltipContent>
      </Tooltip>
    </div>
  )
}

function ActionButton({ thread, action, contact, page, carryOn, disabled }: { thread: ChatThread; action: FailureAction; contact: Contact; page: string | null; carryOn: (prominent: boolean) => React.ReactNode; disabled: boolean }) {
  const tryAgain = (
    <CardButton prominent disabled={disabled} onClick={() => void thread.tryAgainAfterFailure()}>
      Try Again
    </CardButton>
  )
  switch (action.kind) {
    case 'signInAgain':
    case 'updateKey':
      if (page === null) return tryAgain
      return (
        <CardButton prominent disabled={disabled} onClick={() => window.open(page, '_blank', 'noopener,noreferrer')} aria-description="Opens Hermes’s settings on your gateway in a new tab">
          {action.kind === 'signInAgain' ? 'Sign In Again' : 'Update Key'}
        </CardButton>
      )
    case 'openBilling':
      return (
        <CardButton prominent onClick={() => window.open(action.url, '_blank', 'noopener,noreferrer')} aria-description="Opens the provider’s billing page in a new tab">
          Add Credit
        </CardButton>
      )
    case 'switchModel':
      return <SwitchModel thread={thread} contact={contact} disabled={disabled} />
    case 'setUpModel':
    case 'tryAgain':
      return tryAgain
    case 'tryAgainAt':
      return (
        <CardButton prominent disabled={disabled} onClick={() => thread.tryAgainAt(action.date)} aria-description={`Sends your message again at ${limitTime(action.date)}`}>
          Continue When the Limit Resets
        </CardButton>
      )
    case 'carryOn':
      return carryOn(true)
  }
}

function SwitchModel({ thread, contact, disabled }: { thread: ChatThread; contact: Contact; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const picking = useModelPicking(thread)
  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) void thread.loadModels()
        }}
      >
        <PopoverTrigger asChild>
          <CardButton prominent disabled={disabled || thread.model === null}>
            Switch Model
          </CardButton>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[300px] overflow-hidden bg-floating p-0 shadow-float">
          <ModelList thread={thread} agentName={contact.name} agentDefault={contact.details} picking={picking} dismiss={() => setOpen(false)} phone={false} />
        </PopoverContent>
      </Popover>
      {picking.alerts}
    </>
  )
}

/** The card's code, for a report or a search, with Copy. */
function ErrorCodeLine({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <p className="flex items-center gap-1.5 text-[12px] text-secondary-ink">
      <span>
        Error code <span className="font-mono select-text">{code}</span>
      </span>
      <button
        type="button"
        // The clipboard needs a secure context; on plain http the code stays selectable instead.
        onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => undefined)}
        aria-label={copied ? 'Copied' : `Copy ${code}`}
        className="flex cursor-pointer items-center gap-1 rounded-md px-1 text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Copy className="size-3" aria-hidden="true" />
        {copied ? 'Copied' : 'Copy'}
      </button>
    </p>
  )
}
