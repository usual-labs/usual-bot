/**
 * The computer card, first of what sits above a chat's message box. Registered with the composer when
 * this module loads.
 */
import { Monitor } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { type ComposerAccessoryProps, registerAboveComposer } from '@/features/composer/accessories'
import { useShell } from '@/features/shell/ShellContext'
import { useShellNavigation } from '@/features/shell/navigation'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'
import { labs } from '@/model/settings/labs'
import { screenStill } from '@/model/screen/screenStill'
import { ScreenStillPicture } from '@/features/screen/ComputerStill'
import { CardButton } from '@/features/thread/cards/Card'
import { cn } from '@/lib/utils'

/**
 * Over the message box when the Bot's newest reply asks you to do a step on its computer (sign in, a
 * code, a payment): the Bot's own sentence, and what to do. Hermes sends no event for this
 * (`computerAsk.ts`), and nothing on the gateway waits for the card. It shows a
 * still of the screen, so a gateway without `display.thumbnail` shows no card.
 */
/** The Bot's screen and its still, shared with the header's button and the screen panel. */
function useComputer({ gateway, contact }: Pick<ComposerAccessoryProps, 'gateway' | 'contact'>) {
  const app = useApp()
  const screen = useModel(useMemo(() => (contact.kind === 'agent' ? mediaHub(app).screen(gateway, contact) : null), [app, gateway, contact]))
  const still = useModel(useMemo(() => (screen ? screenStill(screen, () => gateway.onlineLink) : null), [screen, gateway]))
  return { screen, still }
}

/**
 * Whether the card can show: the chat can ask you to the Bot's computer while its screen is on and
 * the gateway has a still of it. The header's button reads the status; whether there are stills is
 * asked once here. Mounted whether the card shows or not, since the card's showing waits on it.
 */
function ComputerReadiness({ gateway, contact, thread }: ComposerAccessoryProps) {
  const { screen, still } = useComputer({ gateway, contact })
  const ready = gateway.isDemo || still?.offersHandoff === true
  const online = gateway.linkState.isOnline || gateway.isDemo
  const asksStill = online && still !== null && still.offersStill === null && screen?.hasScreen === true && screen.status?.running === true
  useEffect(() => {
    if (asksStill) void still?.refreshStill()
  }, [asksStill, still])
  useEffect(() => thread.setComputerReady(ready), [thread, ready])
  return null
}

export function ComputerAskCard({ gateway, contact, thread, isInChat = false }: ComposerAccessoryProps & { isInChat?: boolean }) {
  const navigation = useShellNavigation()
  const { isPhone } = useShell()
  const { screen, still } = useComputer({ gateway, contact })
  const [isFinishing, setIsFinishing] = useState(false)
  const online = gateway.linkState.isOnline || gateway.isDemo
  const ask = thread.computerAsk
  if (!ask) return null
  const agentName = contact.name

  /** Hands control back if you have it, then tells the Bot to carry on. A hand back that fails sends nothing: the Bot couldn't use its computer yet. */
  const finish = async () => {
    setIsFinishing(true)
    try {
      if (screen?.isYours) {
        await screen.handBack()
        if (screen.isYours) return
      }
      thread.finishComputerAsk()
    } finally {
      setIsFinishing(false)
    }
  }

  return (
    <section aria-label={`${agentName} needs you at its computer`} className={cn('flex flex-col gap-2.5 p-3', isInChat ? 'bot-side rounded-chat-card phone:max-w-(--bubble-max) phone:bg-bubble wide:border wide:border-border' : 'rounded-chat-card border border-border bg-floating shadow-float')}>
      <div className="flex min-w-0 items-start gap-3">
        {still && (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => navigation.openScreen('computer')}
            className="w-[116px] shrink-0 hover:brightness-90 rounded-xl"
          >
            <ScreenStillPicture still={still} height={72} />
          </button>
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="flex items-center gap-2 text-[13px] font-medium text-ink">
            <Monitor className="size-4 shrink-0 text-needs-you-ink" aria-hidden="true" />
            {agentName} needs you at its computer
          </h3>
          <p className="line-clamp-3 text-[13px] text-secondary-ink">{ask.why}</p>
          {screen?.problem && <p className="text-[12px] text-danger">{screen.problem}</p>}
        </div>
      </div>
      <div className={isPhone ? 'flex flex-col gap-2' : 'flex flex-wrap justify-end gap-2'}>
        <CardButton fill={isPhone} onClick={() => thread.skipComputerAsk()} aria-description={`Hides this. Nothing is sent to ${agentName}.`}>
          Skip
        </CardButton>
        {/* Says what it does: it sends a message, which starts a reply. */}
        <CardButton
          fill={isPhone}
          disabled={isFinishing || (!thread.canSend && !thread.isDemo) || !online}
          onClick={() => void finish()}
          aria-description="Hands the computer back if you have it, and sends “I’m done on your computer. Please carry on.”"
        >
          Tell {agentName} to Carry On
        </CardButton>
        <CardButton prominent fill={isPhone} onClick={() => navigation.openScreen('computer')} aria-description={`Shows ${agentName}’s screen live, to watch or take over`}>
          Open Screen
        </CardButton>
      </div>
    </section>
  )
}

registerAboveComposer({
  id: 'computerAsk',
  order: -10,
  // With the screen in the chat (Settings › Labs), the ask is on its card there.
  shows: ({ thread }) => thread.computerAsk !== null && !labs.liveScreen,
  watch: (props) => <ComputerReadiness {...props} />,
  render: (props) => <ComputerAskCard {...props} />
})
