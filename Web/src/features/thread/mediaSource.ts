/**
 * A file a message names, fetched from the gateway once and kept a while, so a message scrolled away and
 * back (or a chat opened again) doesn't fetch it again. Images you sent show from this app's copy until
 * the gateway has them.
 */
import { createContext, useContext, useEffect, useState } from 'react'
import { fileKind } from '@/features/files/fileKind'
import { loadFile, type ViewedFile } from '@/features/files/fileSource'
import { describeError } from '@/gateway/errors'
import type { PileSize } from '@/model/chat/picturePile'
import { fileTab, type ShownFile } from '@/model/pane/tabs'

/** Where a conversation's files come from, and what opens one. */
export interface MediaSource {
  gatewayId: string
  /** Whose files a path names: the chat's Bot, or a room member. */
  profile: string | null
  sessionId: string | null
  isDemo: boolean
  /** Images you sent, by gateway path, before the gateway has them. */
  sentImages?: ReadonlyMap<string, Blob>
  /** Opens a file in the side pane (over the whole page on a phone). */
  openFile: (file: ShownFile) => void
  /** Opens a picture full size among the chat's others (PictureViewer.tsx); `profile`: whose files its path names. */
  openPicture?: (path: string, profile: string | null) => void
  /** Opens pictures that came together at their first, with only them to step through. */
  openPile?: (paths: readonly string[], profile: string | null) => void
  /** The bytes of a file sent with a room's message, by the address its picture has (`roomFileAddress`); `null` for any other path. */
  roomFile?: (address: string) => Promise<Blob> | null
  /** The gateway's reachable, so a file not fetched yet can be. */
  isOnline: boolean
}

export const MediaContext = createContext<MediaSource | null>(null)

export function useMediaSource(): MediaSource | null {
  return useContext(MediaContext)
}

/** A file a message names, opened: a picture full size among the chat's others, anything else as a tab. */
export function openMedia(source: MediaSource | null, file: { name: string; path: string }) {
  if (source?.openPicture && fileKind(file.path) === 'image') source.openPicture(file.path, source.profile)
  else openAsTab(source, file)
}

/** A file a message names, in the side pane, whatever it is. */
export function openAsTab(source: MediaSource | null, file: { name: string; path: string }) {
  source?.openFile(fileTab(file.path, source.profile ?? undefined, file.name))
}

/** The file's name, from its path. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

const kept = new Map<string, Blob>()
const keptLimit = 80 * 1024 * 1024
let keptBytes = 0

function keep(key: string, blob: Blob) {
  kept.delete(key)
  kept.set(key, blob)
  keptBytes += blob.size
  // The oldest go first, past the limit.
  for (const [old, value] of kept) {
    if (keptBytes <= keptLimit || old === key) break
    kept.delete(old)
    keptBytes -= value.size
  }
}

export type FilePhase = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; url: string; blob: Blob } | { kind: 'failed'; message: string }

/**
 * The file at `path` as an object URL, once `enabled`. A failure can be tried again with `retry`;
 * offline, nothing is fetched until the gateway is back.
 */
export function useGatewayFile(path: string | null, enabled = true): { phase: FilePhase; retry: () => void } {
  const source = useMediaSource()
  const [phase, setPhase] = useState<FilePhase>({ kind: 'idle' })
  const [attempt, setAttempt] = useState(0)
  const key = source && path ? [source.gatewayId, source.profile, path].join('\u0000') : null
  const sent = path ? source?.sentImages?.get(path) : undefined
  const online = source?.isOnline ?? false

  useEffect(() => {
    if (!enabled || !source || !path || !key) return
    let url: string | null = null
    const show = (blob: Blob) => {
      url = URL.createObjectURL(blob)
      setPhase({ kind: 'ready', url, blob })
    }
    const known = sent ?? kept.get(key)
    if (known) {
      show(known)
      return () => {
        if (url) URL.revokeObjectURL(url)
      }
    }
    if (!online && !source.isDemo) {
      setPhase({ kind: 'failed', message: 'Not downloaded yet. Connect to your gateway to see it.' })
      return
    }
    const controller = new AbortController()
    setPhase({ kind: 'loading' })
    const file: ViewedFile = { name: fileName(path), path }
    const bytes =
      source.roomFile?.(path) ??
      loadFile({ gatewayId: source.gatewayId, file, profile: source.profile, sessionId: source.sessionId, isDemo: source.isDemo, signal: controller.signal })
    bytes.then(
      (blob) => {
        if (controller.signal.aborted) return
        keep(key, blob)
        show(blob)
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setPhase({ kind: 'failed', message: describeError(error) })
      }
    )
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
    // `source` changes identity on each render of the pane; what it names is in `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, attempt, sent, online])

  return { phase, retry: () => setAttempt((value) => value + 1) }
}

/** How big each picture is, once seen: opened again, its place is there before it is, so nothing moves. */
const pixelsSeen = new Map<string, PileSize>()

/** A picture's own size, when it's known, and how to say what it is once it has loaded. */
export function usePicturePixels(path: string): { pixels: PileSize | null; loaded: (image: HTMLImageElement) => void } {
  const source = useMediaSource()
  const key = [source?.gatewayId, source?.profile, path].join('\u0000')
  const [, setSeen] = useState<PileSize | null>(null)
  const loaded = (image: HTMLImageElement) => {
    const now = { width: image.naturalWidth, height: image.naturalHeight }
    const known = pixelsSeen.get(key)
    if (known?.width === now.width && known.height === now.height) return
    pixelsSeen.set(key, now)
    setSeen(now)
  }
  return { pixels: pixelsSeen.get(key) ?? null, loaded }
}

let playing: HTMLMediaElement | null = null

/** One thing plays at a time: starting one pauses the other. */
export function startedPlaying(element: HTMLMediaElement) {
  if (playing && playing !== element && !playing.paused) playing.pause()
  playing = element
}
