/**
 * Port of UsualUI/BringOver/BringOverParts.swift: a step of a Bring Over plan, the Hermes step, the
 * main Bot hidden or missing with the one thing to do, a file added, and a count in the preview.
 */
import { Check, FileText, LoaderCircle, type LucideIcon, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { describeError } from '@/gateway/errors'
import { cn } from '@/lib/utils'
import { showBot } from '@/model/bots/editing'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { bringOverProblem, mainBotState } from '@/model/mainBot'
import { resumeBot } from '@/model/bots/pausing'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'

/** One step: its number, or a check once it's done, then what it is. */
export function BringOverStep({ number, done = false, title, detail, trailing, children }: { number: number; done?: boolean; title: string; detail?: string; trailing?: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex items-start gap-3 py-1">
      <span
        role="img"
        aria-label={done ? 'Done' : `Step ${number}`}
        className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold', done ? 'bg-online text-white' : 'bg-selection text-ink')}
      >
        {done ? <Check aria-hidden="true" className="size-3.5" strokeWidth={3} /> : number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-[14px] text-ink">{title}</span>
        {detail && <span className="text-[13px] text-secondary-ink">{detail}</span>}
        {children}
      </div>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </li>
  )
}

/** The steps, numbered for a screen reader too. */
export function BringOverSteps({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[13px] text-secondary-ink">{title}</h3>
      <ol className="flex flex-col gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5">{children}</ol>
    </section>
  )
}

/** Step 1, Hermes: connected, or Connect and Get Hermes from whoever opened Bring Over. */
export function HermesStep({ gateway, connect, getHermes }: { gateway: GatewayModel | null; connect?: () => void; getHermes?: () => void }) {
  const app = useApp()
  if (gateway) {
    const name = gatewayName(app.activeGateway ?? gateway.summary) || 'Hermes'
    return <BringOverStep number={1} done title="Hermes" detail={`Connected to ${name}`} />
  }
  return (
    <BringOverStep number={1} title="Hermes" detail="Connect yours, or get it first">
      <div className="flex gap-2 pt-1">
        {connect && (
          <Button type="button" size="sm" onClick={connect}>
            Connect
          </Button>
        )}
        {getHermes && (
          <Button type="button" variant="outline" size="sm" onClick={getHermes}>
            Get Hermes
          </Button>
        )}
      </div>
    </BringOverStep>
  )
}

/** The main Bot paused, hidden or missing: what's wrong, and the one thing to do about it. */
export function MainBotNotice({ gateway }: { gateway: GatewayModel }) {
  useModel(gateway)
  const [fixing, setFixing] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const state = mainBotState(gateway)
  const text = bringOverProblem(state)
  if (!text) return null
  const fix = () => {
    setProblem(null)
    if (state.kind === 'hidden') {
      setFixing(true)
      void showBot(gateway, state.bot)
        .catch((error: unknown) => setProblem(describeError(error)))
        .finally(() => setFixing(false))
    } else if (state.kind === 'paused') {
      setFixing(true)
      void resumeBot(gateway, state.bot).finally(() => setFixing(false))
    } else {
      gateway.readRosterSoon()
    }
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-[14px]" role="status">
      <p className="text-ink">{text}</p>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={fixing} onClick={fix}>
          {state.kind === 'hidden' ? `Show ${state.bot.name}` : state.kind === 'paused' ? `Resume ${state.bot.name}` : 'Check Again'}
        </Button>
        {fixing && <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-secondary-ink" />}
      </div>
      {problem && (
        <p className="text-danger select-text" role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}

/** A file added to Bring Over, with a way to take it out again. */
export function BringOverFileRow({ name, problem, remove }: { name: string; problem?: string | null; remove: () => void }) {
  return (
    <div className="flex items-start gap-2 text-[14px]">
      <FileText aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-secondary-ink" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-ink">{name}</span>
        {problem && <span className="text-[13px] text-danger">{problem}</span>}
      </div>
      <button type="button" onClick={remove} aria-label={`Remove ${name}`} className="cursor-pointer rounded-full p-0.5 text-secondary-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  )
}

/** A count in the preview: an icon, what it is, and how many. */
export function BringOverCountRow({ icon: Icon, title, detail, trailing }: { icon: LucideIcon; title: string; detail: string; trailing?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5 text-[14px]">
      <Icon aria-hidden="true" className="size-[18px] shrink-0 text-ink" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-ink">{title}</span>
        <span className="text-[13px] text-secondary-ink">{detail}</span>
      </div>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
  )
}

/** A group of counts, with what it's about above it. */
export function BringOverCounts({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-[13px] text-secondary-ink">{title}</h3>
      <div className="flex flex-col divide-y divide-border rounded-xl border border-border bg-surface">{children}</div>
    </section>
  )
}

/** What went wrong sending, in red. */
export function BringOverProblem({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <p className="text-[13px] text-danger select-text" role="alert">
      {text}
    </p>
  )
}
