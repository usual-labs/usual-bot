/**
 * How full a chat's context is: the app calls it the chat's memory, says how full it is without
 * tokens, and offers Make Room once it's filling. On the phone layout the profile's row opens it as a
 * page of its own (`/profile/context`).
 */
import { LoaderCircle } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ChatUsage } from '@/model/chat/chatModel'
import { useThread } from '@/model/react'
import { fillingPercent } from '@/features/composer/modelChoices'
import { registerProfilePage } from '@/features/profile/extensions'
import { ProfileForm, ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'

type Context = NonNullable<ChatUsage['context']>

export const contextTitle = 'Chat memory'

/** Hermes's own count rather than the provider's. */
const approx = (context: Context) => (context.estimated ? '~' : '')
export const isFilling = (context: Context) => context.percent >= fillingPercent

/** "38% full". */
export function contextRowValue(context: Context): string {
  return `${approx(context)}${context.percent}% full`
}

/** Under Make Room: what it does, and why it can't now. */
export function compressFooter({ filling, canCompress, isCompressing, canSend }: { filling: boolean; canCompress: boolean; isCompressing: boolean; canSend: boolean }): string {
  if (!canCompress && !isCompressing && canSend) return 'Try again once the Bot has finished.'
  const what = 'Sums up older messages. You still see them here.'
  return filling ? `Nearly full. ${what}` : what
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

/** The gauge in the profile: Chat memory, how full it is, and Make Room once it's nearly full. */
export function ContextGauge({ thread, context }: { thread: ChatThread; context: Context }) {
  const filling = isFilling(context)
  const title = contextTitle
  return (
    <div className="flex w-full flex-col gap-1.5" role="group" aria-label={title}>
      <div className="flex items-baseline gap-2">
        <span className="flex-1">{title}</span>
        <span className={cn('text-[13px] tabular-nums', filling ? 'text-needs-you-ink' : 'text-secondary-ink')}>{contextRowValue(context)}</span>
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

/** The phone's page: how full it is, and Make Room. */
export function ContextPage({ thread }: { thread: ChatThread | null }) {
  useEffect(() => {
    void thread?.loadUsage()
  }, [thread])
  const context = thread?.usage?.context ?? null
  if (!thread || !context) {
    return (
      <ProfileForm>
        <ProfileSection>
          <ProfileNote>The gateway hasn’t said how full this chat is yet.</ProfileNote>
        </ProfileSection>
      </ProfileForm>
    )
  }
  const filling = isFilling(context)
  return (
    <ProfileForm>
      <ProfileSection>
        <div className="flex flex-col gap-2.5 px-3.5 py-3.5">
          <p className="text-[22px] font-semibold text-ink tabular-nums">{contextRowValue(context)}</p>
          <ContextBar context={context} compressing={thread.isCompressing} label={contextTitle} />
        </div>
      </ProfileSection>
      <ProfileSection footer={compressFooter({ filling, canCompress: thread.canCompress, isCompressing: thread.isCompressing, canSend: thread.canSend })}>
        {thread.isCompressing ? (
          <p className="flex min-h-11 items-center gap-2.5 px-3.5 text-[13px] text-secondary-ink" role="status">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            Making room…
          </p>
        ) : (
          <Button
            type="button"
            variant="ghost"
            className={cn('h-11 justify-start rounded-none px-3.5 font-normal', filling ? 'text-needs-you-ink hover:text-needs-you-ink' : 'text-new-line hover:text-new-line')}
            disabled={!thread.canCompress}
            onClick={() => void thread.compress()}
          >
            Make Room
          </Button>
        )}
      </ProfileSection>
    </ProfileForm>
  )
}

function ContextOfBot({ contactId }: { contactId: string }) {
  return <ContextPage thread={useThread(contactId)} />
}

// The phone's Context row opens this; it has no row of its own.
registerProfilePage({
  id: 'context',
  title: contextTitle,
  icon: LoaderCircle,
  hidden: true,
  render: ({ contact }) => <ContextOfBot contactId={contact.id} />
})
