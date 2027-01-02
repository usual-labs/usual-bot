/** Under the files: photos still coming, or what macOS has to allow before a picture of the screen. */
import { LoaderCircle, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { MacAttach } from '@/features/composer/macAttach'
import { permissionWords } from '@/features/desk/permissionWords'

export function MacAttachLine({ mac }: { mac: MacAttach }) {
  if (mac.coming > 0) {
    return (
      <p role="status" className="flex items-center gap-2 px-2 text-[12px] text-secondary-ink">
        <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
        {mac.coming === 1 ? 'Getting your photo…' : `Getting ${mac.coming} photos…`}
      </p>
    )
  }
  if (!mac.needs) return null
  return (
    <div role="alert" className="flex items-center gap-2.5 px-2 text-[13px] leading-snug text-secondary-ink">
      <p className="min-w-0 flex-1 py-1">{permissionWords('screenRecording', mac.needs.asked)}</p>
      <Button type="button" size="sm" variant="outline" onClick={mac.allow}>
        {mac.needs.asked ? 'Open Settings' : 'Continue'}
      </Button>
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={mac.dismiss}>
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}
