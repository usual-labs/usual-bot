/**
 * Port of UsualUI/Screen/ComputerAskCard.swift and UsualUI/Thread/AllowedInChat.swift: two things
 * that sit above a chat's message box. Registered with the composer when this module loads, at
 * Composer.swift's places on the Mac: the computer card first of all (-10), the allowed line last (60).
 */
import { Monitor, ShieldCheck, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { type ComposerAccessoryProps, registerAboveComposer } from '@/features/composer/accessories'
import { chatPreferences, useChatPreferences } from '@/features/settings/chatPreferences'
import { useShell } from '@/features/shell/ShellContext'
import { useShellNavigation } from '@/features/shell/navigation'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'
import { screenStill } from '@/model/screen/screenStill'
import { ScreenStillPicture } from '@/features/screen/ComputerStill'
import { CardButton } from '@/features/thread/cards/Card'

/**
 * Over the message box when the Bot's newest reply asks you to do a step on its computer (sign in, a
 * code, a payment): the Bot's own sentence, and what to do. Hermes sends no event for this
 * (`computerAsk.ts`), and nothing on the gateway waits for the card. Like the Mac's, it shows a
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

function ComputerAskCard({ gateway, contact, thread }: ComposerAccessoryProps) {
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
      if (screen?.control === 'you') {
        await screen.handBack()
        if (screen.control === 'you') return
      }
      thread.finishComputerAsk()
    } finally {
      setIsFinishing(false)
    }
  }

  return (
    <section aria-label={`${agentName} needs you at its computer`} className="flex flex-col gap-2.5 rounded-[20px] bg-floating p-3 shadow-float">
      <div className="flex min-w-0 items-start gap-3">
        {still && (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => navigation.openScreen('computer')}
            className="w-[116px] shrink-0 cursor-pointer rounded-xl"
          >
            <ScreenStillPicture still={still} height={72} />
          </button>
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
            <Monitor className="size-4 shrink-0 text-needs-you-ink" aria-hidden="true" />
            {agentName} needs you at its computer
          </h3>
          <p className="line-clamp-3 text-[13px] text-secondary-ink">{ask.why}</p>
          {screen?.problem && <p className="text-[12px] text-danger">{screen.problem}</p>}
        </div>
      </div>
      <div className={isPhone ? 'flex flex-col gap-2' : 'flex flex-wrap justify-end gap-2'}>
        <CardButton fill={isPhone} onClick={() => thread.skipComputerAsk()} aria-description={`Puts this away. Nothing is sent to ${agentName}.`}>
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
        <CardButton prominent fill={isPhone} onClick={() => navigation.openScreen('computer')} aria-description={`Shows ${agentName}’s screen live, where you can take over`}>
          Open Screen
        </CardButton>
      </div>
    </section>
  )
}

/**
 * A line above the message box after “Allow in this chat”: what you allowed, so a wider allow isn't
 * forgotten once its card has gone. Clicking it opens What You've Allowed. There's no Turn off: Hermes
 * has no call to take a session approval back, so ✕ only hides the line, and that page can bring it back.
 */
export function AllowedInChat({ commands, hide, open }: { commands: readonly string[]; hide: () => void; open: () => void }) {
  const listed = new Intl.ListFormat(undefined, { type: 'conjunction' }).format(commands.map((command) => `“${command}”`))
  return (
    <div className="flex items-center gap-2 rounded-[18px] bg-floating py-1.5 pr-2 pl-3.5 shadow-float">
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" onClick={open} className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-2 rounded-md py-0.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <ShieldCheck className="size-3.5 shrink-0 translate-y-0.5 text-secondary-ink" aria-hidden="true" />
            <span className="line-clamp-2 min-w-0 text-[12.5px] [overflow-wrap:anywhere] text-ink">Allowed in this chat: {listed} and commands like it</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>Shows what you’ve allowed. It lasts until the gateway restarts or the chat is summarised.</TooltipContent>
      </Tooltip>
      <button
        type="button"
        onClick={hide}
        aria-label="Hide"
        aria-description="Hides this line. What you allowed stays allowed, and listed."
        className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-secondary-ink outline-none hover:bg-ink/8 hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  )
}

/** Simple shows no commands, so neither does this. */
const showsAllowedLine = ({ thread }: ComposerAccessoryProps) => chatPreferences.advancedView && thread.allowedInChat.length > 0 && !thread.hidesAllowedLine

function AllowedInChatBar(props: ComposerAccessoryProps) {
  // Follows a change of view at once.
  useChatPreferences()
  const navigation = useShellNavigation()
  const { thread } = props
  if (!showsAllowedLine(props)) return null
  return <AllowedInChat commands={thread.allowedInChat} hide={() => thread.hideAllowedInChat()} open={() => navigation.openProfile('allowed')} />
}

registerAboveComposer({
  id: 'computerAsk',
  order: -10,
  shows: ({ thread }) => thread.computerAsk !== null,
  watch: (props) => <ComputerReadiness {...props} />,
  render: (props) => <ComputerAskCard {...props} />
})
registerAboveComposer({ id: 'allowed', order: 60, shows: showsAllowedLine, render: (props) => <AllowedInChatBar {...props} /> })
