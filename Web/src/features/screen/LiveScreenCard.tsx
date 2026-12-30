/**
 * The Bot's screen at the end of its chat (Settings › Labs): what it's doing on its computer or in its browser,
 * and, when its reply asks you to do a step there, that and what to do about it. Its size stays the same while
 * the Bot works, so the chat doesn't move.
 */
import { Globe, Monitor, X } from 'lucide-react'
import { useRef } from 'react'
import { useFinishAsk, useLivePicture, useStill } from '@/features/screen/useLiveScreen'
import { useShell } from '@/features/shell/ShellContext'
import { useShellNavigation } from '@/features/shell/navigation'
import { CardButton, CardSurface } from '@/features/thread/cards/Card'
import { useInSight } from '@/features/thread/inSight'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'
import type { BotMachine } from '@/model/screen/setUpAsk'

const names = { computer: 'Computer', browser: 'Browser' }

export function LiveScreenCard({ gateway, contact, thread, machine }: { gateway: GatewayModel; contact: Contact; thread: ChatThread; machine: BotMachine }) {
  const hub = mediaHub(useApp())
  const navigation = useShellNavigation()
  const { isPhone } = useShell()
  const place = useRef<HTMLDivElement>(null)
  const { picture, isCurrent, note, title, opens, hide } = useLivePicture(hub, gateway, contact, thread, machine, useInSight(place))
  const still = useStill(hub, gateway, contact)
  const { screen } = still
  useModel(screen)
  const { isFinishing, finish } = useFinishAsk(still, thread)
  const ask = machine === 'computer' ? thread.computerAsk : null
  const { name } = contact
  const Icon = machine === 'computer' ? Monitor : Globe
  const open = () => navigation.openScreen(machine)
  const isOnline = gateway.linkState.isOnline || gateway.isDemo
  return (
    <CardSurface label={ask ? `${name} needs you at its computer` : `${name}’s ${names[machine]}`} className="max-w-[440px]">
      <div ref={place} data-slot="live-screen" data-asks={ask ? '' : undefined} className="flex h-5 items-center gap-2 text-[13px] text-secondary-ink">
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span className="shrink-0 font-medium text-ink">{names[machine]}</span>
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {(ask || hide) && (
          <button type="button" aria-label={ask ? 'Skip' : 'Hide'} aria-description={`Hides this. Nothing is sent to ${name}.`} title={ask ? 'Skip' : 'Hide'} onClick={() => (ask ? thread.skipComputerAsk() : hide?.())} className="-m-1.5 shrink-0 cursor-pointer rounded-full p-1.5 outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {ask && (
        <div className="flex flex-col gap-0.5">
          <h3 className="text-[14px] font-semibold text-ink">Action needed</h3>
          <p className="line-clamp-4 text-[13.5px] text-secondary-ink">{ask.why}</p>
        </div>
      )}
      <button
        type="button"
        onClick={open}
        disabled={!opens}
        aria-label={opens ? `Open ${name}’s ${names[machine]}` : `The last page in ${name}’s Browser`}
        aria-description={note ?? undefined}
        className="relative block aspect-[8/5] w-full cursor-pointer overflow-hidden disabled:cursor-default rounded-xl border border-border bg-black outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {picture && <img src={picture} alt="" draggable={false} className={cn('absolute inset-0 size-full object-contain', !isCurrent && 'opacity-50')} />}
        {note && <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2.5 py-1 text-[12px] font-medium text-white">{note}</span>}
      </button>
      {ask && screen.problem && <p className="text-[12.5px] text-danger">{screen.problem}</p>}
      {ask && (
        <div className={cn('flex gap-2', isPhone ? 'flex-col' : 'justify-end')}>
          {/* It sends a message, which starts a reply. */}
          <CardButton fill={isPhone} disabled={isFinishing || (!thread.canSend && !thread.isDemo) || !isOnline} onClick={() => void finish()} aria-description={`Hands the computer back if you have it, and tells ${name} to carry on.`}>
            I’m Done
          </CardButton>
          {/* A tab of the side pane, which opens again with the app: taking over is a press there, so a restart never does it. */}
          <CardButton prominent fill={isPhone} onClick={open} aria-description={`Shows ${name}’s screen live, where you can take over`}>
            Open Screen
          </CardButton>
        </div>
      )}
    </CardSurface>
  )
}
