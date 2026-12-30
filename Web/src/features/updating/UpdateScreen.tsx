/**
 * The Mac app's update, over the whole window: asking about a new version, putting it in, and once the
 * app is back, the gateway getting its part (`updateWait.ts`). The iPhone's is Mobile/src/UpdateScreen.tsx.
 */
import { Dialog } from 'radix-ui'
import { type ReactNode, useEffect } from 'react'
import { openSheets, useCountsAsSheet } from '@/components/sheets'
import { Button } from '@/components/ui/button'
import { Her } from '@/features/updating/Her'
import { idleSeconds, watchIdle } from '@/lib/idle'
import { isMacBusy } from '@/lib/macBusy'
import { macUpdate } from '@/lib/macUpdate'
import type { AppModel } from '@/model/AppModel'
import { type Scene, startingAgain, updateSteps, updateWait } from '@/model/checkup/updateWait'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'

/** Nobody has typed, scrolled or pointed for this long: a window that fills up then interrupts nothing. */
const stillSeconds = 30

export function MacUpdateScreen({ app }: { app: AppModel }) {
  const { ready, isAsking, isGoingIn, isPutOff, isWanted } = useModel(macUpdate)
  const { step, problem } = useModel(updateWait)
  const waits = ready !== null && !ready.isBack && !isPutOff && !isAsking && step === null
  useEffect(() => {
    if (!waits) return
    watchIdle()
    const look = () => {
      const isStill = isWanted || idleSeconds() >= stillSeconds
      if (!isStill || isMacBusy() || openSheets.count > 0 || document.visibilityState !== 'visible') return
      watch('update.asked')
      macUpdate.ask()
    }
    look()
    const timer = setInterval(look, 1_000)
    return () => clearInterval(timer)
  }, [waits, isWanted])

  if (step !== null) {
    const { scene, title, line } = updateSteps[step]
    return (
      <Full scene={scene} from={{ scene: 'parcel', at: 2.9 }} title={title} line={problem ?? line} onEscape={() => updateWait.leave()}>
        {step !== 'done' && (
          <Button size="lg" variant="secondary" onClick={() => updateWait.leave()}>
            Go to Chats
          </Button>
        )}
        {step === 'failed' && (
          <Button size="lg" onClick={() => updateWait.tryAgain()}>
            Try Again
          </Button>
        )}
      </Full>
    )
  }
  if (isGoingIn) return <Full key="ask" scene="parcel" title={startingAgain.title} line={startingAgain.line} />
  if (!ready || !isAsking) return null
  return (
    <Full key="ask" scene="waiting" title="Update Usual Bot" line={`Usual Bot ${ready.version} is ready. Use it now, or get it when you quit.`} more={ready.words} onEscape={() => macUpdate.putOff()}>
      <Button size="lg" variant="secondary" onClick={() => macUpdate.putOff()}>
        Not Now
      </Button>
      <Button size="lg" onClick={() => macUpdate.use(app)}>
        Update
      </Button>
    </Full>
  )
}

interface FullProps {
  scene: Scene
  /** Where she comes from, when that was before this window. */
  from?: { scene: Scene; at: number }
  title: string
  line: string
  more?: string
  onEscape?: () => void
  children?: ReactNode
}

function Full({ scene, from, title, line, more, onEscape, children }: FullProps) {
  useCountsAsSheet()
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Content
          className="desktop-drag fixed inset-0 z-50 flex flex-col items-center justify-center bg-pane p-8 text-center outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none"
          onEscapeKeyDown={(event) => {
            event.preventDefault()
            onEscape?.()
          }}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <Her scene={scene} from={from} size={176} />
          {/* Room for the longest of them, so she and the buttons stay where they are. */}
          <div aria-live="polite" className="mt-9 flex min-h-[118px] max-w-[440px] flex-col items-center gap-2">
            <Dialog.Title className="text-[22px] leading-7 font-semibold text-ink">{title}</Dialog.Title>
            <Dialog.Description className="text-[14px] leading-5 text-secondary-ink">{line}</Dialog.Description>
            {more && <p className="line-clamp-2 text-[13px] leading-[18px] text-secondary-ink">{more}</p>}
          </div>
          <div className="flex h-10 gap-2.5">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
