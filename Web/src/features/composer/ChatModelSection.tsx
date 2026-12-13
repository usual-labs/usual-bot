/**
 * Port of `ChatModelSection` (UsualUI/Thread/ModelControls.swift), UsualUI/Thread/ContextGauge.swift
 * (`ContextGauge`, `ThinkingControl`, `PromptCacheLine`) and `PhoneChatSection`
 * (UsualUI/Profile/ProfilePhone.swift): the chat's model, how hard it thinks and how full its context
 * is, as the Bot profile's "This Chat" section. A model or level pick changes this chat only; Make
 * Default saves it as the Bot's own. Registers itself with the profile when this module loads.
 */
import { Brain, ChevronRight, ChevronsUpDown, Gauge, LoaderCircle, Pin, Snowflake, Zap } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Slider } from '@/components/ui/slider'
import { fillingPercent, levelName, promptCacheWords, takesReasoning, thinkingName } from '@/features/composer/modelChoices'
import { ModelButton, useModelPicking } from '@/features/composer/ModelPicker'
import { registerProfileSection } from '@/features/profile/extensions'
import { ProfileRow, ProfileSection } from '@/features/profile/ProfileParts'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type ChatModel, type ChatUsage, isWarm, modelLevels, nearestLevel, type PromptCache, type ReasoningLevel, shownReasoning, tokens } from '@/model/chat/chatModel'
import type { Contact } from '@/model/contact'
import { useThread } from '@/model/react'

type Context = NonNullable<ChatUsage['context']>

function ChatModelSection({ contact, layout }: { contact: Contact; layout: 'panel' | 'page' }) {
  const thread = useThread(contact.id)
  if (!thread?.model) return null
  return <Section thread={thread} model={thread.model} contact={contact} phone={layout === 'page'} />
}

function Section({ thread, model, contact, phone }: { thread: ChatThread; model: ChatModel; contact: Contact; phone: boolean }) {
  const picking = useModelPicking(thread)
  const context = thread.usage?.context ?? null
  const buttonProps = { thread, model, agentName: contact.name, agentDefault: contact.details, picking }
  return (
    <ProfileSection title="This Chat">
      {phone ? (
        <>
          <ModelButton {...buttonProps} asRow />
          {takesReasoning(thread.modelProviders, model) && <ThinkingMenu thread={thread} model={model} agentName={contact.name} />}
          {thread.usage && context && <ContextRow thread={thread} usage={thread.usage} context={context} />}
        </>
      ) : (
        <>
          <ProfileRow>
            <span className="flex-1">Model</span>
            <ModelButton {...buttonProps} />
          </ProfileRow>
          {takesReasoning(thread.modelProviders, model) && (
            <ProfileRow>
              <ThinkingControl thread={thread} model={model} agentName={contact.name} />
            </ProfileRow>
          )}
          {thread.usage && context && (
            <ProfileRow>
              <ContextGauge thread={thread} usage={thread.usage} context={context} />
            </ProfileRow>
          )}
        </>
      )}
      {picking.alerts}
    </ProfileSection>
  )
}

/**
 * How hard the Bot thinks in this chat, as a stepped slider over the levels the model takes, with the
 * level's name beside it and Make Default once it's set. Nothing set reads Default, with the knob
 * faded at Medium (or the level the model takes instead) until you move it: the provider's own
 * default isn't reported. A saved level the model doesn't take reads as the one Hermes sends instead.
 */
export function ThinkingControl({ thread, model, agentName }: { thread: ChatThread; model: ChatModel; agentName: string }) {
  // Where the knob is while it's dragged: the level changes once, when you let go, not at every step it passes.
  const [draft, setDraft] = useState<number | null>(null)
  const levels = modelLevels(thread.modelProviders, model)
  const current = shownReasoning(thread.modelProviders, model)
  const index = draft ?? Math.max(levels.indexOf(current ?? nearestLevel('medium', levels)), 0)
  const commit = (value: number) => {
    setDraft(null)
    const level: ReasoningLevel | undefined = levels[Math.min(Math.max(Math.round(value), 0), levels.length - 1)]
    if (level && level !== current) thread.setReasoning(level)
  }
  const shown = thinkingName(current)
  const lowest = levels[0]
  const highest = levels[levels.length - 1]
  return (
    <div className="flex w-full flex-col gap-1">
      <div className="flex items-baseline gap-2">
        <span className="flex-1">Thinking</span>
        <span className={current ? 'text-ink' : 'text-secondary-ink'}>{shown}</span>
        {current && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="self-center text-secondary-ink"
            title={`Make this ${agentName}’s default thinking`}
            aria-label={`Make Default for ${agentName}`}
            onClick={() => void thread.makeReasoningDefault()}
          >
            <Pin className="size-3.5" aria-hidden="true" />
          </Button>
        )}
      </div>
      {/* A model that takes one level has nothing to slide between. */}
      {lowest && highest && levels.length > 1 && (
        <div className="flex items-center gap-2 text-[12px] text-secondary-ink">
          <span aria-hidden="true">{levelName(lowest)}</span>
          <Slider
            min={0}
            max={levels.length - 1}
            step={1}
            value={[index]}
            onValueChange={([value]) => setDraft(value)}
            // The keyboard steps without a drag; both end here.
            onValueCommit={([value]) => commit(value)}
            aria-label="Thinking"
            aria-valuetext={draft === null ? shown : levelName(levels[draft] ?? lowest)}
            title="How hard the Bot thinks in this chat"
            className={cn('flex-1', !current && draft === null && 'opacity-60')}
          />
          <span aria-hidden="true">{levelName(highest)}</span>
        </div>
      )}
    </div>
  )
}

/** The phone's Thinking row: a menu of the levels, with Make Default once one is set. */
function ThinkingMenu({ thread, model, agentName }: { thread: ChatThread; model: ChatModel; agentName: string }) {
  const current = shownReasoning(thread.modelProviders, model)
  const shown = thinkingName(current)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Thinking: ${shown}`}
        aria-description="How hard the Bot thinks in this chat"
        className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left text-[14px] text-ink outline-none hover:bg-ink/8 focus-visible:bg-ink/8"
      >
        <Brain className="size-[17px] shrink-0 text-secondary-ink" strokeWidth={1.75} aria-hidden="true" />
        <span className="flex-1">Thinking</span>
        <span className="flex items-center gap-1 text-secondary-ink">
          {shown}
          <ChevronsUpDown className="size-3.5" aria-hidden="true" />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="bg-floating shadow-float">
        <DropdownMenuRadioGroup value={current ?? ''} onValueChange={(value) => value !== current && thread.setReasoning(value as ReasoningLevel)}>
          {modelLevels(thread.modelProviders, model).map((level) => (
            <DropdownMenuRadioItem key={level} value={level}>
              {levelName(level)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {current && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void thread.makeReasoningDefault()}>
              <Pin aria-hidden="true" />
              Make Default for {agentName}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Hermes's own count rather than the provider's. */
const approx = (context: Context) => (context.estimated ? '~' : '')
const isFilling = (context: Context) => context.percent >= fillingPercent

/** How full the chat's context is, always in view in the profile: a bar, the numbers, and Compress, which turns prominent once the context is filling up. */
export function ContextGauge({ thread, usage, context }: { thread: ChatThread; usage: ChatUsage; context: Context }) {
  const filling = isFilling(context)
  const totals = `${tokens(usage.input)} in, ${tokens(usage.output)} out, ${usage.calls === 1 ? '1 call' : `${usage.calls} calls`}`
  const details = usage.compressions > 0 ? `${totals} · compressed ${usage.compressions === 1 ? 'once' : `${usage.compressions} times`}` : totals
  return (
    <div className="flex w-full flex-col gap-1.5" role="group" aria-label="Context">
      <div className="flex items-baseline gap-2">
        <span className="flex-1">Context</span>
        <span className={cn('text-[13px] tabular-nums', filling ? 'text-needs-you-ink' : 'text-secondary-ink')}>
          {approx(context)}
          {tokens(context.used)} of {tokens(context.max)} · {approx(context)}
          {context.percent}%
        </span>
      </div>
      {/* Plain shapes, so the bar takes the amber once it's filling. */}
      <div role="meter" aria-label="Context" aria-valuemin={0} aria-valuemax={100} aria-valuenow={context.percent} aria-valuetext={`${context.percent} percent full`} className="h-1.5 overflow-hidden rounded-full bg-ink/10">
        <div
          className={cn('h-full rounded-full transition-[width] duration-300 ease-out', filling ? 'bg-needs-you-ink' : 'bg-ink/70', thread.isCompressing && 'opacity-50')}
          style={{ width: `${Math.min(Math.max(context.percent, 0), 100)}%` }}
        />
      </div>
      <div className="flex items-center gap-2 text-[12px] text-secondary-ink">
        {thread.isCompressing ? (
          <span className="flex flex-1 items-center gap-1.5" role="status">
            <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
            Compressing… summarizing older messages.
          </span>
        ) : (
          <>
            <span className="flex-1">{details}</span>
            <Button
              type="button"
              size="sm"
              variant={filling ? 'default' : 'outline'}
              disabled={!thread.canCompress}
              onClick={() => void thread.compress()}
              title="Summarize the older part of this chat so the Bot has room again"
              aria-description="Summarizes older messages so the Bot has room again"
              className={cn('h-7 rounded-full px-3 text-[12px]', filling && 'bg-needs-you-ink text-primary-foreground hover:bg-needs-you-ink/90')}
            >
              Compress
            </Button>
          </>
        )}
      </div>
      {thread.promptCache && <PromptCacheLine cache={thread.promptCache} />}
    </div>
  )
}

/** Whether the provider still has the chat cached, so the next message reads it cheaply, counting down to when it goes cold. */
export function PromptCacheLine({ cache }: { cache: PromptCache }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const Icon = isWarm(cache, now) ? Zap : Snowflake
  return (
    <p className="flex items-center gap-1.5 text-[12px] text-secondary-ink" title="While the prompt is cached, the next message costs less and starts sooner">
      <Icon className="size-3" aria-hidden="true" />
      {promptCacheWords(cache.warmUntil, now)}
    </p>
  )
}

/** The phone's Context row: how full, with a ring, opening the gauge on a sheet. */
function ContextRow({ thread, usage, context }: { thread: ChatThread; usage: ChatUsage; context: Context }) {
  const [open, setOpen] = useState(false)
  const filling = isFilling(context)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Context"
        aria-valuetext={`${context.percent} percent full`}
        className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left text-[14px] text-ink outline-none hover:bg-ink/8 focus-visible:bg-ink/8"
      >
        <Gauge className="size-[17px] shrink-0 text-secondary-ink" strokeWidth={1.75} aria-hidden="true" />
        <span className="flex-1">Context</span>
        <span className={filling ? 'text-needs-you-ink' : 'text-secondary-ink'}>
          {approx(context)}
          {context.percent}% used
        </span>
        <ContextRing percent={context.percent} filling={filling} />
        <ChevronRight className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="gap-0 rounded-t-[18px] bg-floating pb-[max(16px,env(safe-area-inset-bottom))]">
          <SheetHeader>
            <SheetTitle>Context</SheetTitle>
            <SheetDescription className="sr-only">How full this chat’s context is.</SheetDescription>
          </SheetHeader>
          <div className="px-4 text-[14px] text-ink">
            <ContextGauge thread={thread} usage={usage} context={context} />
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}

function ContextRing({ percent, filling }: { percent: number; filling: boolean }) {
  const radius = 7
  const circumference = 2 * Math.PI * radius
  const shown = Math.min(Math.max(percent, 0), 100) / 100
  return (
    <svg viewBox="0 0 18 18" className="size-[18px] -rotate-90" aria-hidden="true">
      <circle cx="9" cy="9" r={radius} fill="none" strokeWidth="2.5" className="stroke-ink/10" />
      <circle cx="9" cy="9" r={radius} fill="none" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={`${circumference * shown} ${circumference}`} className={filling ? 'stroke-needs-you-ink' : 'stroke-ink/70'} />
    </svg>
  )
}

registerProfileSection({ id: 'this-chat', render: ({ contact, layout }) => <ChatModelSection contact={contact} layout={layout} /> })
