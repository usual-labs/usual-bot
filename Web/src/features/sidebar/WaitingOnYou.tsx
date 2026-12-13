/**
 * Port of UsualUI/QuickMessage/WaitingSheet.swift and WaitingOnYou.swift's rows: "Waiting on you"
 * at the top of the sidebar (wide) and the chat list (phone), and the sheet it opens. Approvals are
 * answered in place, a room reply that stopped partway is tried again in place, and the rest open
 * their chat. Answering the last one leaves the sheet saying so, with Done to close it.
 */
import { CircleCheck, Hand } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useShell } from '@/features/shell/ShellContext'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type Observable, useModel } from '@/model/observable'
import { sidebarWaitingRows, type WaitingRow } from '@/model/sidebar/waiting'
import { cn } from '@/lib/utils'

/**
 * The rows, kept up to date: the gateway says when a chat starts or stops needing you, and each
 * chat or room listed says when one of its requests is answered, as when a Bot asks twice.
 */
function useWaitingRows(gateway: GatewayModel, advanced: boolean): WaitingRow[] {
  useModel(gateway)
  const [, setVersion] = useState(0)
  const rows = sidebarWaitingRows(gateway, advanced)
  const ids = [...new Set(rows.map((row) => row.contact.id))]
  const key = ids.join('\n')
  useEffect(() => {
    const sources: Observable[] = ids.flatMap((id) => {
      const source = gateway.existingThread(id) ?? gateway.rooms.get(id)
      return source ? [source] : []
    })
    const stops = sources.map((source) => source.subscribe(() => setVersion((version) => version + 1)))
    return () => stops.forEach((stop) => stop())
    // `key` stands for `ids`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, key])
  return rows
}

/** The row above the chats: "Waiting on you" and its count, in the amber of the needs-you dot. In the rail, the hand with the count alone. Nothing while nothing waits. */
export function WaitingEntryRow({ gateway, layout, openChat }: { gateway: GatewayModel; layout: 'mac' | 'phone' | 'rail'; openChat: (id: string) => void }) {
  const shell = useShell()
  const advanced = useChatPreferences().advancedView
  const count = useWaitingRows(gateway, advanced).length
  if (!count) return null
  const open = () => shell.showDialog((close) => <WaitingSheet gateway={gateway} openChat={openChat} close={close} />)
  const badge = (
    <span className={cn('inline-flex items-center justify-center rounded-full bg-needs-you-ink font-semibold text-window', layout === 'rail' ? 'h-[18px] min-w-[18px] px-1 text-[10.5px]' : 'h-[22px] min-w-[22px] px-[7px] text-[13px]')}>{count}</span>
  )
  if (layout === 'rail') {
    return (
      <div className="flex justify-center py-1">
        <button
          type="button"
          onClick={open}
          aria-label={`Waiting on you, ${count} waiting`}
          title="Approvals, questions and sign-ins waiting on you"
          className="relative inline-flex size-10 cursor-pointer items-center justify-center rounded-full bg-needs-you-fill text-needs-you-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Hand className="size-4 fill-current" aria-hidden="true" />
          <span className="absolute -right-1.5 -bottom-1">{badge}</span>
        </button>
      </div>
    )
  }
  return (
    <button
      type="button"
      onClick={open}
      aria-label={`Waiting on you, ${count} waiting`}
      title={layout === 'mac' ? 'Approvals, questions and sign-ins waiting on you' : undefined}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        layout === 'phone' ? 'px-4 py-3 active:bg-selection' : 'rounded-[12px] bg-needs-you-fill px-3 py-[9px]'
      )}
    >
      <Hand className="size-3.5 fill-current text-needs-you-ink" aria-hidden="true" />
      <span className={cn('flex-1 font-medium text-ink', layout === 'phone' ? 'text-[17px]' : 'text-[15px]')}>Waiting on you</span>
      {badge}
    </button>
  )
}

/** Every row, approvals answered in place. */
export function WaitingSheet({ gateway, openChat, close }: { gateway: GatewayModel; openChat: (id: string) => void; close: () => void }) {
  const advanced = useChatPreferences().advancedView
  const rows = useWaitingRows(gateway, advanced)
  const online = gateway.isDemo || gateway.onlineLink !== null
  const open = (id: string) => {
    close()
    openChat(id)
  }
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && close()}>
      <DialogContent className="flex max-h-[min(560px,calc(100%-48px))] flex-col bg-floating shadow-float sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>Waiting on you</DialogTitle>
        </DialogHeader>
        {rows.length ? (
          <ul className="thin-scroll -mx-2 flex min-h-0 flex-col gap-2 overflow-y-auto px-2">
            {rows.map((row) => (
              <li key={row.id}>
                <WaitingRowView row={row} online={online} open={open} />
              </li>
            ))}
          </ul>
        ) : (
          <div role="status" className="flex flex-col items-center gap-2 py-10 text-center">
            <CircleCheck className="size-7 text-secondary-ink" aria-hidden="true" />
            <p className="text-[15px] font-medium text-ink">Nothing is waiting on you</p>
            <p className="text-[13px] text-secondary-ink">When a Bot needs an approval, an answer or a sign-in, it shows here.</p>
          </div>
        )}
        <DialogFooter>
          <Button onClick={close}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function WaitingRowView({ row, online, open }: { row: WaitingRow; online: boolean; open: (id: string) => void }) {
  const { isPhone } = useShell()
  const action = row.action
  const isApproval = action.kind === 'approve'
  // Offline, an answer couldn't reach the Bot, so only Open works.
  const buttons = (
    <div className="flex shrink-0 items-center gap-2">
      {action.kind === 'approve' && (
        <>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="sm" className="rounded-full" disabled={!online} onClick={() => action.answer('deny')}>
                Don’t allow
              </Button>
            </TooltipTrigger>
            <TooltipContent>Doesn’t run it. {row.contact.name} is told and carries on.</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="sm" className="rounded-full" disabled={!online} onClick={() => action.answer('once')}>
                Allow once
              </Button>
            </TooltipTrigger>
            <TooltipContent>Allows it this time only.</TooltipContent>
          </Tooltip>
        </>
      )}
      {action.kind === 'retry' && (
        <>
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => open(row.contact.id)}>
            Open
          </Button>
          <Button size="sm" className="rounded-full" disabled={!online} onClick={action.retry}>
            Try Again
          </Button>
        </>
      )}
      {action.kind === 'open' && (
        <Button size="sm" className="rounded-full" onClick={() => open(row.contact.id)}>
          Open
        </Button>
      )}
    </div>
  )
  const text = (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="text-[13.5px] text-ink">{row.title}</span>
      {row.detail && <span className={cn('truncate text-[12.5px] text-secondary-ink', isApproval && 'font-mono')}>{row.detail}</span>}
    </span>
  )
  const avatar = <ContactAvatar contact={row.avatar ?? row.contact} members={[]} size={isPhone ? 32 : 28} showsStatus={false} />
  // A phone is too narrow for the buttons beside the text: they go under it.
  return isPhone ? (
    <div className="flex flex-col gap-2.5 rounded-2xl bg-selection/60 p-3">
      <div className="flex items-start gap-3">
        {avatar}
        {text}
      </div>
      <div className="flex justify-end">{buttons}</div>
    </div>
  ) : (
    <div className="flex items-center gap-3 rounded-2xl bg-selection/60 py-2.5 pr-2.5 pl-3">
      {avatar}
      {text}
      {buttons}
    </div>
  )
}
