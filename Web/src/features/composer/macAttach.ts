/**
 * What the Mac adds to +: Apple's photo picker, a picture of an area you drag out, and one of a window
 * you pick by name. Each lands in the box, and nothing is sent. Until macOS lets the app record the
 * screen, a window comes from macOS's own chooser, which needs no permission (`screenSnapshot.ts`).
 */
import { useState } from 'react'
import { announce } from '@/components/announce'
import { type AttachmentIntake, takeIn } from '@/features/composer/attachments'
import { canSnapshotScreen, numberedName, snapshotScreen } from '@/features/composer/screenSnapshot'
import { mimeType } from '@/features/files/fileKind'
import { desktopMac } from '@/lib/desktop'
import { type AttachmentProblem } from '@/model/chat/attachmentNotice'
import type { DesktopGrab, DesktopView } from '@shared/desktopMac'

const mostFileBytes = 50 * 1024 * 1024

export interface MacAttach {
  /** Each is `null` where this app can't. */
  choosePhotos: (() => void) | null
  pictureArea: (() => void) | null
  /** macOS's own chooser. */
  pictureAny: (() => void) | null
  /** The windows and screens to pick from; `null` for macOS's chooser instead. */
  views: DesktopView[] | null
  /** Reads `views` again. */
  look: () => void
  picture: (view: DesktopView) => void
  /** Photos picked and not here yet: some come from iCloud. */
  coming: number
  /** macOS has to allow the screen first; `asked` once only System Settings can. */
  needs: { asked: boolean } | null
  allow: () => void
  dismiss: () => void
}

export function useMacAttach({ names, take, limit, focus }: { names: readonly string[]; take: ((intake: AttachmentIntake) => void) | undefined; limit?: number; focus: () => void }): MacAttach {
  const [views, setViews] = useState<DesktopView[] | null>(null)
  const [coming, setComing] = useState(0)
  const [needs, setNeeds] = useState<MacAttach['needs']>(null)
  const mac = desktopMac

  // `take` is the box's it was asked from, wherever you are once the picture is in.
  const add = async (files: File[], problems: AttachmentProblem[] = []) => {
    take?.(await takeIn(files, { limit, problems }))
    focus()
  }
  const refuse = (notice: string) => take?.({ attachments: [], notice })
  const keep = async (grab: DesktopGrab, base: string, failed: string) => {
    if (grab.kind === 'picture') return add([new File([grab.png as BlobPart], numberedName(base, names), { type: 'image/png' })])
    if (grab.kind === 'needs') return setNeeds({ asked: grab.asked })
    if (grab.kind === 'failed') refuse(failed)
    focus()
  }
  const area = async () => {
    if (!mac) return
    setNeeds(null)
    await keep(await mac.grab('area'), 'Area', 'macOS didn’t give a picture of that area. Try again.')
  }

  return {
    views,
    look: () => void mac?.views?.().then(setViews, () => setViews(null)),
    picture: (view) => void mac?.pictureOf?.(view.id).then((grab) => keep(grab, view.kind === 'screen' ? 'Screen' : 'Window', 'macOS didn’t give a picture of it. It may have closed.')),
    pictureArea: mac?.views ? () => void area() : null,
    pictureAny: canSnapshotScreen()
      ? () =>
          void snapshotScreen(names).then(
            (picture) => {
              if (picture) take?.({ attachments: [picture], notice: null })
              focus()
            },
            (error: unknown) => refuse(error instanceof Error ? error.message : String(error))
          )
      : null,
    choosePhotos: mac?.photos
      ? () =>
          void mac.photos!(setComing)
            .then(async (picked) => {
              if (picked.kind === 'failed') return refuse('The photo picker didn’t open. Use Choose Files instead.')
              if (picked.kind === 'cancelled') return focus()
              const files: File[] = []
              const problems: AttachmentProblem[] = Array.from({ length: picked.failed }, () => ({ name: null, reason: { kind: 'unreadable' } }))
              for (const { name, data } of picked.files) {
                if (data) files.push(new File([data as BlobPart], name, { type: mimeType(name) }))
                else problems.push({ name, reason: { kind: 'tooLarge', limit: limit ?? mostFileBytes } })
              }
              await add(files, problems)
              if (files.length > 0) announce(files.length === 1 ? 'Photo added' : `${files.length} photos added`)
            })
            .finally(() => setComing(0))
      : null,
    coming,
    needs,
    allow: () =>
      void mac?.allow('screenRecording').then((allowed) => {
        if (allowed) return area()
        setNeeds({ asked: true })
      }),
    dismiss: () => setNeeds(null)
  }
}
