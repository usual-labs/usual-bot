/**
 * The chat's actions at the top of a wide page's profile, each an icon over its name: not the computer and the
 * browser, which are over the chat, beside this. A dot shows while the
 * Bot is using what it opens; a ring, that it's open. What they do is `@/features/shell/botActions`'s.
 */
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { type BotAction, useBotActions } from '@/features/shell/botActions'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { cn } from '@/lib/utils'

export function BotActionButtons({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const actions = useBotActions(gateway, contact).filter(({ id }) => id !== 'computer' && id !== 'browser')
  return (
    <div className="flex gap-2">
      {actions.map((action) => (
        <ActionButton key={action.id} action={action} name={action.id === 'terminal' ? `${contact.name}’s Terminal` : action.name} />
      ))}
    </div>
  )
}

function ActionButton({ action, name }: { action: BotAction; name: string }) {
  const { icon: Icon, isEnabled, isOn, working } = action
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={working ? `${name}, in use` : name}
          aria-description={working ?? undefined}
          aria-pressed={action.id === 'terminal' ? isOn : undefined}
          disabled={!isEnabled}
          onClick={action.run}
          className={cn(
            'flex h-[54px] min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-[10px] bg-ink/6 text-ink outline-none hover:bg-ink/10 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:hover:bg-ink/6',
            isOn && 'ring-[1.5px] ring-ink/35 ring-inset',
            !isEnabled && '[&>*]:opacity-40'
          )}
        >
          <span className="relative flex h-5 items-center">
            <Icon className="size-[17px]" strokeWidth={2} aria-hidden="true" />
            {working && <span aria-hidden="true" className="absolute -top-0.5 -right-[5px] size-2 rounded-full bg-online" />}
          </span>
          <span className="max-w-full truncate px-1 text-[11px] leading-none font-medium">{action.title}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent>{action.tip}</TooltipContent>
    </Tooltip>
  )
}
