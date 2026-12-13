/**
 * Port of the picture half of UsualUI/QuickMessage/ScreenContext.swift, for a browser: ask about
 * what's on your screen. The Mac's ⌥Space panel takes the front window or an area you drag out; a
 * page can only ask the browser to share a screen, window or tab (`getDisplayMedia`), where the
 * browser lets it (not on phones). One frame is kept as a picture for the next message, and the
 * sharing stops at once. Nothing is taken until you pick in the browser's own chooser. The Mac's
 * Selected Text has no browser equivalent: a page can't read another app's selection.
 */
import { toast } from 'sonner'
import { uuid } from '@/gateway/json'
import type { Attachment } from '@/model/chat/attachment'

/** The longest side of the picture: enough to read a screen, and well under the gateway's 25 MB. */
const maxPixels = 2560

/** Whether this browser can share the screen with a page. */
export function canSnapshotScreen(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
}

/** "Window.png", "Screen.png" or "Browser tab.png", by what you shared; a number when two would match, as the Mac numbers its window pictures. */
export function snapshotName(surface: string | undefined, taken: readonly string[]): string {
  const base = surface === 'window' ? 'Window' : surface === 'browser' ? 'Browser tab' : 'Screen'
  let name = `${base}.png`
  for (let number = 2; taken.includes(name); number++) name = `${base} ${number}.png`
  return name
}

export class ScreenSnapshotProblem extends Error {}

/** A picture of what you pick to share; `null` when you close the chooser without picking. */
export async function snapshotScreen(taken: readonly string[]): Promise<Attachment | null> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
  } catch (error) {
    const name = (error as { name?: string } | null)?.name
    if (name === 'NotAllowedError' || name === 'AbortError') return null
    throw new ScreenSnapshotProblem(`The browser didn’t share the screen: ${(error as Error)?.message ?? String(error)}`)
  }
  try {
    const track = stream.getVideoTracks()[0]
    const surface = track?.getSettings().displaySurface
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    await video.play()
    // The first frame can arrive a moment after playing starts.
    if (video.videoWidth === 0) await new Promise((resolve) => video.addEventListener('resize', resolve, { once: true }))
    const scale = Math.min(1, maxPixels / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
    video.srcObject = null
    const data = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!data) throw new ScreenSnapshotProblem('The picture of the screen couldn’t be made. Try again.')
    return { id: uuid(), name: snapshotName(surface, taken), data }
  } finally {
    stream.getTracks().forEach((track) => track.stop())
  }
}

/** Add What's on Screen: the picture goes in the box beside the files there, and the box gets the typing back. */
export function addScreenSnapshot(waiting: readonly Attachment[], add: (files: Attachment[]) => void, then: () => void) {
  snapshotScreen(waiting.map((file) => file.name)).then(
    (picture) => {
      if (picture) add([picture])
      then()
    },
    (error: unknown) => toast.error('Couldn’t add what’s on screen', { description: (error as Error).message })
  )
}
