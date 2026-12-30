/**
 * What's wrong with the whole gateway, by the chat list instead of above each chat's message box (Settings ›
 * Labs): it can't be reached, and a subscription near its limit. The rail has room for a button that opens each,
 * and so has the header of a chat with no list beside it.
 */
import { OctagonX, TriangleAlert, Wifi, WifiOff, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useConnectionNoticed } from '@/features/composer/ConnectionNotice'
import { connectionCardWords, usePlanWarnings } from '@/features/sidebar/gatewayNotices'
import { dismissLimit } from '@/features/usage/dismissedLimits'
import { cn } from '@/lib/utils'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useLabs } from '@/model/settings/labs'
import { isUsedUp, limitCardWords } from '@/model/usage/planLimit'
import type { RoomPlanWarning } from '@/model/usage/PlanLimitOverview'

export function GatewayCards({ gateway, isRail = false }: { gateway: GatewayModel; isRail?: boolean }) {
  return useLabs().clearBox ? <Cards gateway={gateway} isRail={isRail} /> : null
}

function Cards({ gateway, isRail }: { gateway: GatewayModel; isRail: boolean }) {
  const isUnreachable = useConnectionNoticed(gateway.linkState)
  const limits = usePlanWarnings(gateway)
  return (
    <>
      {isUnreachable && (isRail ? <ConnectionButton gateway={gateway} size={32} side="right" /> : <ConnectionCard gateway={gateway} />)}
      {limits.map((found) => {
        const { dismissKey } = found.warning
        if (!isRail) return <LimitCard key={dismissKey} found={found} />
        const { Icon, tone, words } = limitLook(found)
        return (
          <Opens key={dismissKey} label={words.title} size={32} side="right" icon={Icon} tone={tone}>
            <LimitCard found={found} isBare />
          </Opens>
        )
      })}
    </>
  )
}

/** In a chat's header where no list is beside it to have the card. */
export function ConnectionMark({ gateway, size, className }: { gateway: GatewayModel; size: number; className?: string }) {
  const { clearBox } = useLabs()
  const isUnreachable = useConnectionNoticed(gateway.linkState)
  return clearBox && isUnreachable ? <ConnectionButton gateway={gateway} size={size} side="bottom" className={className} /> : null
}

function ConnectionButton({ gateway, size, side, className }: { gateway: GatewayModel; size: number; side: 'right' | 'bottom'; className?: string }) {
  return (
    <Opens label={connectionCardWords(gateway.linkState).title} size={size} side={side} icon={gateway.linkState.hasNetwork ? Wifi : WifiOff} tone="text-needs-you-ink" className={className}>
      <ConnectionCard gateway={gateway} isBare />
    </Opens>
  )
}

function Opens({ label, size, side, icon, tone, className, children }: { label: string; size: number; side: 'right' | 'bottom'; icon: typeof Wifi; tone: string; className?: string; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton label={label} icon={icon} size={size} className={cn(tone, className)} />
      </PopoverTrigger>
      <PopoverContent side={side} align="end" sideOffset={8} className="w-[270px] rounded-2xl border-border bg-floating p-3.5 shadow-float">
        {children}
      </PopoverContent>
    </Popover>
  )
}

function ConnectionCard({ gateway, isBare = false }: { gateway: GatewayModel; isBare?: boolean }) {
  const { linkState } = gateway
  const { title, detail } = connectionCardWords(linkState)
  const isTrying = linkState.kind === 'connecting'
  return (
    <Card title={title} detail={detail} isBare={isBare} icon={linkState.hasNetwork ? Wifi : WifiOff} tone="text-needs-you-ink">
      {linkState.hasNetwork && (
        <div className="flex justify-end">
          <Button type="button" size="xs" disabled={isTrying} onClick={() => gateway.reconnect()}>
            {isTrying ? 'Connecting…' : 'Retry'}
          </Button>
        </div>
      )}
    </Card>
  )
}

function limitLook({ warning, members }: RoomPlanWarning) {
  const isUp = isUsedUp(warning.limit)
  return { isUp, Icon: isUp ? OctagonX : TriangleAlert, tone: isUp ? 'text-danger' : 'text-needs-you-ink', words: limitCardWords(warning, members.map(({ name }) => name)) }
}

/** ✕ hides it until the next band, or its limit resets. A used-up one stays, as no reply comes until then. */
function LimitCard({ found, isBare = false }: { found: RoomPlanWarning; isBare?: boolean }) {
  const { isUp, Icon, tone, words } = limitLook(found)
  return <Card title={words.title} detail={words.detail} isBare={isBare} icon={Icon} tone={tone} hide={isUp ? undefined : () => dismissLimit(found.warning.dismissKey)} />
}

function Card({ title, detail, isBare, icon: Icon, tone, hide, children }: { title: string; detail: string; isBare: boolean; icon: typeof Wifi; tone: string; hide?: () => void; children?: ReactNode }) {
  return (
    <section aria-label={title} className={cn('flex flex-col gap-1.5', !isBare && 'rounded-xl bg-selection px-3 py-2.5')}>
      <div role="status" className="flex items-start gap-2">
        <Icon aria-hidden="true" className={cn('mt-0.5 size-3.5 shrink-0', tone)} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
          <p className="text-[12px] text-secondary-ink">{detail}</p>
        </div>
        {hide && <IconButton label="Hide this warning" icon={X} look="plain" size={22} className="-mt-0.5 -mr-1" onClick={hide} />}
      </div>
      {children}
    </section>
  )
}
