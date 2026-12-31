/** The Mac app has a newer version, or the one before a stopped one, on its way or ready to go in when it restarts. */
import { CircleArrowDown, Loader2 } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Her } from '@/features/updating/Her'
import { macUpdate } from '@/lib/macUpdate'
import { cn } from '@/lib/utils'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'

/** Above the sidebar's foot: where it waits once you said Not Now to the full window (`MacUpdateScreen`). The rail has room for a button. */
export function MacUpdateCard({ isRail }: { isRail: boolean }) {
  const app = useApp()
  const { coming, ready, isPutOff } = useModel(macUpdate)
  if (coming !== null) {
    const words = `Downloading Usual Bot ${coming}…`
    return (
      <p role="status" className={cn('flex items-center gap-2 rounded-xl text-[13px] text-secondary-ink', isRail ? 'size-8 justify-center' : 'bg-selection px-3 py-2.5')}>
        <Loader2 aria-hidden="true" className="size-3.5 shrink-0 motion-safe:animate-spin" />
        <span className={isRail ? 'sr-only' : undefined}>{words}</span>
      </p>
    )
  }
  if (!ready || ready.isBack || !isPutOff) return null
  const use = () => macUpdate.use(app)
  if (isRail) return <IconButton size={32} label={`Update to Usual Bot ${ready.version}`} icon={CircleArrowDown} onClick={use} />
  const title = `Usual Bot ${ready.version} is ready`
  return (
    <section aria-label={title} className="flex items-center gap-2.5 rounded-xl bg-selection px-3 py-2.5">
      <Her scene="waiting" size={40} />
      <h2 className="min-w-0 flex-1 text-[13px] leading-[17px] font-semibold text-ink">{title}</h2>
      <Button type="button" size="xs" onClick={use}>
        Update
      </Button>
    </section>
  )
}

/** This version was stopped (`Services/updates`): a question rather than a card, as it's better not to keep using it. */
export function MacGoBack() {
  const { ready, isPutOff } = useModel(macUpdate)
  return (
    <AlertDialog open={ready?.isBack === true && !isPutOff} onOpenChange={(open) => !open && macUpdate.putOff()}>
      <AlertDialogContent className="bg-floating shadow-float">
        <AlertDialogHeader>
          <AlertDialogTitle>This version has a problem</AlertDialogTitle>
          <AlertDialogDescription>Usual Bot {ready?.version} is ready to come back. Restart now, or it comes back the next time you quit.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Later</AlertDialogCancel>
          <AlertDialogAction onClick={macUpdate.restart}>Go Back</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
