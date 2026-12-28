/**
 * A picture as a chat shows it: a small copy of a big one, and the picture itself when it's small, moves
 * or can't be copied here. Opening it shows the picture itself (PictureViewer.tsx).
 */
import { useEffect, useState } from 'react'
import type { PileSize } from '@/model/chat/picturePile'
import { stopwatch, watch } from '@/model/watch/watch'
import { type FilePhase, useGatewayFile, useMediaSource, usePicturePixels } from '@/features/thread/mediaSource'

export interface CopyRequest {
  id: number
  blob: Blob
  /** The screen's pixels to a point. */
  density: number
}

export interface CopyAnswer {
  id: number
  /** `pixels`: the picture's own size. Null leaves the chat with the picture itself. */
  made: { blob: Blob; pixels: PileSize } | null
}

interface Copy {
  url: string
  pixels: PileSize
}

/** By what the picture is; null for one the chat shows as it is. The least lately made go first, past the limit. */
const copies = new Map<string, Copy | null>()
const copiesLimit = 400

const making = new Map<string, Promise<void>>()
const waiting = new Map<number, (made: CopyAnswer['made']) => void>()
let worker: Worker | null = null
let asked = 0

const canCopy = () => typeof Worker === 'function' && typeof OffscreenCanvas === 'function'

function answered(id: number, made: CopyAnswer['made']) {
  waiting.get(id)?.(made)
  waiting.delete(id)
  if (waiting.size > 0) return
  // Nothing left to make: it doesn't stay for the next one.
  worker?.terminate()
  worker = null
}

function askWorker(blob: Blob): Promise<CopyAnswer['made']> {
  return new Promise((resolve) => {
    const id = ++asked
    waiting.set(id, resolve)
    try {
      if (!worker) {
        worker = new Worker(new URL('./smallCopy.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }: MessageEvent<CopyAnswer>) => answered(data.id, data.made)
        worker.onerror = () => {
          watch('problem.picture_copy')
          for (const left of [...waiting.keys()]) answered(left, null)
        }
      }
      const request: CopyRequest = { id, blob, density: Math.max(2, Math.ceil(window.devicePixelRatio || 1)) }
      worker.postMessage(request)
    } catch {
      answered(id, null)
    }
  })
}

const megabytes = ({ width, height }: PileSize) => Math.round((width * height * 4) / 1024 / 1024)

function makeCopy(key: string, blob: Blob): Promise<void> {
  const already = making.get(key)
  if (already) return already
  const ms = stopwatch()
  const made = askWorker(blob).then((copy) => {
    making.delete(key)
    copies.set(key, copy && { url: URL.createObjectURL(copy.blob), pixels: copy.pixels })
    if (copy) watch('picture.copied', { ms: ms(), whole_mb: megabytes(copy.pixels) })
    for (const [old, value] of copies) {
      if (copies.size <= copiesLimit) break
      copies.delete(old)
      if (value) URL.revokeObjectURL(value.url)
    }
  })
  making.set(key, made)
  return made
}

export interface ChatPicture {
  phase: Exclude<FilePhase, { kind: 'ready' }> | { kind: 'ready'; url: string }
  /** The picture's own size, once known. */
  pixels: PileSize | null
  /** For the drawn image's `onLoad`. */
  loaded: (image: HTMLImageElement) => void
  retry: () => void
}

export function useChatPicture(path: string | null): ChatPicture {
  const source = useMediaSource()
  const key = [source?.gatewayId, source?.profile, path].join('\u0000')
  const copy = copies.get(key)
  const [, setMade] = useState(0)
  // Once there's a copy the picture itself isn't fetched, or let go.
  const { phase, retry } = useGatewayFile(copy ? null : path)
  const { pixels, loaded } = usePicturePixels(path ?? '')
  const blob = phase.kind === 'ready' ? phase.blob : null
  const waits = blob !== null && copy === undefined && canCopy()

  useEffect(() => {
    if (!blob || !waits) return
    let gone = false
    void makeCopy(key, blob).then(() => !gone && setMade((value) => value + 1))
    return () => {
      gone = true
    }
  }, [key, blob, waits])

  if (copy) return { phase: { kind: 'ready', url: copy.url }, pixels: copy.pixels, loaded: () => undefined, retry }
  return { phase: waits ? { kind: 'loading' } : phase, pixels, loaded, retry }
}
