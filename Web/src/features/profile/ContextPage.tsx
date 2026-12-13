/**
 * Port of UsualUI/Thread/ContextGauge.swift's Simple view (`plain`) and `ContextPage` in
 * UsualUI/Profile/ProfilePhone.swift: how full a chat's context is, in each view.
 *
 * The Simple view calls it the chat's memory, says how full it is without tokens, and offers Make
 * Room only once it's filling. On the phone layout the profile's Context row opens it as a page of
 * its own (`/profile/context`): in Advanced, the numbers, the totals so far and Compress Chat.
 */
import { LoaderCircle } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type ChatUsage, tokens } from '@/model/chat/chatModel'
import { modelName } from '@/model/chat/modelName'
import { useThread } from '@/model/react'
import { fillingPercent } from '@/features/composer/modelChoices'
import { registerProfilePage } from '@/features/profile/extensions'
import { ProfileForm, ProfileNote, ProfileRow, ProfileSection } from '@/features/profile/ProfileParts'
import { chatPreferences, useChatPreferences } from '@/features/settings/chatPreferences'

type Context = NonNullable<ChatUsage['context']>

/** The gauge's name in each view. */
export function contextTitle(advanced: boolean): string {
  return advanced ? 'Context' : 'Chat memory'
}

/** Hermes's own count rather than the provider's. */
const approx = (context: Context) => (context.estimated ? '~' : '')
export const isFilling = (context: Context) => context.percent >= fillingPercent

/** The phone's row value: "38% full" in Simple, "38% used" in Advanced. */
export function contextRowValue(context: Context, advanced: boolean): string {
  return `${approx(context)}${context.percent}% ${advanced ? 'used' : 'full'}`
}

/** Under Compress, or Make Room: what it does, and why it can't now. */
export function compressFooter({ advanced, filling, canCompress, isCompressing, canSend }: { advanced: boolean; filling: boolean; canCompress: boolean; isCompressing: boolean; canSend: boolean }): string {
  if (!canCompress && !isCompressing && canSend) return 'Compress works between replies. Try again when the Bot has finished.'
  if (!advanced) {
    const what = 'Sums up older messages so the Bot has room again. You still see them here.'
    return filling ? `Nearly full. ${what}` : what
  }
  const what = 'Hermes summarizes older messages so the Bot has room again. You still see them here.'
  return filling ? `The context is filling up. ${what}` : what
}

/** A bar filled to the context's share, amber once it's filling. Plain shapes, so it takes the colour. */
function ContextBar({ context, compressing, label }: { context: Context; compressing: boolean; label: string }) {
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={context.percent} aria-valuetext={`${context.percent} percent full`} className="h-1.5 overflow-hidden rounded-full bg-ink/10">
      <div
        className={cn('h-full rounded-full transition-[width] duration-300 ease-out', isFilling(context) ? 'bg-needs-you-ink' : 'bg-ink/70', compressing && 'opacity-50')}
        style={{ width: `${Math.min(Math.max(context.percent, 0), 100)}%` }}
      />
    </div>
  )
}

/** The Simple view's gauge in the profile: Chat memory, how full it is, and Make Room once it's nearly full. */
export function PlainContextGauge({ thread, context }: { thread: ChatThread; context: Context }) {
  const filling = isFilling(context)
  const title = contextTitle(false)
  return (
    <div className="flex w-full flex-col gap-1.5" role="group" aria-label={title}>
      <div className="flex items-baseline gap-2">
        <span className="flex-1">{title}</span>
        <span className={cn('text-[13px] tabular-nums', filling ? 'text-needs-you-ink' : 'text-secondary-ink')}>{contextRowValue(context, false)}</span>
      </div>
      <ContextBar context={context} compressing={thread.isCompressing} label={title} />
      {thread.isCompressing ? (
        <span className="flex items-center gap-1.5 text-[12px] text-secondary-ink" role="status">
          <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
          Making room…
        </span>
      ) : (
        filling && (
          <div className="flex items-center gap-2 text-[12px] text-secondary-ink">
            <span className="flex-1">Nearly full. Making room sums up older messages.</span>
            <Button
              type="button"
              size="sm"
              disabled={!thread.canCompress}
              onClick={() => void thread.compress()}
              aria-description="Sums up older messages so the Bot has room again"
              className="h-7 rounded-full bg-needs-you-ink px-3 text-[12px] text-primary-foreground hover:bg-needs-you-ink/90"
            >
              Make Room
            </Button>
          </div>
        )
      )}
    </div>
  )
}

/**
 * The chat's context with room for it, the phone's page: how much is used of the model's window,
 * the totals so far, and Compress Chat with what it does. The Simple view: how full it is, and Make Room.
 */
export function ContextPage({ thread }: { thread: ChatThread | null }) {
  const advanced = useChatPreferences().advancedView
  useEffect(() => {
    void thread?.loadUsage()
  }, [thread])
  const usage = thread?.usage ?? null
  const context = usage?.context ?? null
  if (!thread || !usage || !context) {
    return (
      <ProfileForm>
        <ProfileSection>
          <ProfileNote>The gateway hasn’t said how full this chat is yet.</ProfileNote>
        </ProfileSection>
      </ProfileForm>
    )
  }
  const filling = isFilling(context)
  const model = thread.model ? modelName(thread.model.name) : null
  return (
    <ProfileForm>
      <ProfileSection>
        <div className="flex flex-col gap-2.5 px-3.5 py-3.5">
          {advanced ? (
            <p className="flex items-baseline gap-1.5">
              <span className="text-[30px] font-bold text-ink tabular-nums">
                {approx(context)}
                {tokens(context.used)}
              </span>
              <span className="text-[14px] text-secondary-ink">of {tokens(context.max)} tokens</span>
            </p>
          ) : (
            <p className="text-[30px] font-bold text-ink tabular-nums">{contextRowValue(context, false)}</p>
          )}
          <ContextBar context={context} compressing={thread.isCompressing} label={contextTitle(advanced)} />
          {advanced && (
            <p className={cn('text-[13px]', filling ? 'text-needs-you-ink' : 'text-secondary-ink')}>
              {model ? `${approx(context)}${context.percent}% of ${model}’s window` : contextRowValue(context, false)}
            </p>
          )}
        </div>
      </ProfileSection>
      {advanced && (
        <ProfileSection title="This Chat So Far">
          <Total label="Sent to the model" value={tokens(usage.input)} />
          <Total label="Written by the model" value={tokens(usage.output)} />
          <Total label="Calls" value={usage.calls.toLocaleString()} />
          {usage.compressions > 0 && <Total label="Compressed" value={usage.compressions === 1 ? '1 time' : `${usage.compressions} times`} />}
        </ProfileSection>
      )}
      <ProfileSection footer={compressFooter({ advanced, filling, canCompress: thread.canCompress, isCompressing: thread.isCompressing, canSend: thread.canSend })}>
        {thread.isCompressing ? (
          <p className="flex min-h-11 items-center gap-2.5 px-3.5 text-[14px] text-secondary-ink" role="status">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            {advanced ? 'Compressing… summarizing older messages.' : 'Making room…'}
          </p>
        ) : (
          <Button
            type="button"
            variant="ghost"
            className={cn('h-11 justify-start rounded-none px-3.5 font-normal', filling ? 'text-needs-you-ink hover:text-needs-you-ink' : 'text-new-line hover:text-new-line')}
            disabled={!thread.canCompress}
            onClick={() => void thread.compress()}
          >
            {advanced ? 'Compress Chat' : 'Make Room'}
          </Button>
        )}
      </ProfileSection>
    </ProfileForm>
  )
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <ProfileRow className="justify-between tabular-nums">
      <span>{label}</span>
      <span className="text-secondary-ink">{value}</span>
    </ProfileRow>
  )
}

function ContextOfBot({ contactId }: { contactId: string }) {
  return <ContextPage thread={useThread(contactId)} />
}

// The phone's Context row opens this; it has no row of its own.
registerProfilePage({
  id: 'context',
  get title() {
    return contextTitle(chatPreferences.advancedView)
  },
  icon: LoaderCircle,
  hidden: true,
  render: ({ contact }) => <ContextOfBot contactId={contact.id} />
})
