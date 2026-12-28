// @vitest-environment jsdom
/** A big picture in a chat shows as a small copy made off the page (chatPicture.ts). */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { registerDemoFile } from '@/features/files/fileSource'
import type { CopyAnswer, CopyRequest } from '@/features/thread/chatPicture'
import { MediaContext, type MediaSource } from '@/features/thread/mediaSource'
import { MediaView } from '@/features/thread/Media'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Answers when the test says so. */
class PretendWorker {
  static all: PretendWorker[] = []
  onmessage: ((event: { data: CopyAnswer }) => void) | null = null
  onerror: (() => void) | null = null
  asked: CopyRequest[] = []
  ended = false
  constructor() {
    PretendWorker.all.push(this)
  }
  postMessage(request: CopyRequest) {
    this.asked.push(request)
  }
  terminate() {
    this.ended = true
  }
}

const source: MediaSource = { gatewayId: 'g', profile: 'forge', sessionId: null, isDemo: true, openFile: () => undefined, isOnline: true }
const roots: Root[] = []
let addresses: Map<string, Blob>
let released: string[]

beforeEach(() => {
  PretendWorker.all = []
  addresses = new Map()
  released = []
  vi.stubGlobal('Worker', PretendWorker)
  vi.stubGlobal('OffscreenCanvas', class {})
  URL.createObjectURL = (blob) => {
    const url = `blob:${addresses.size}`
    addresses.set(url, blob as Blob)
    return url
  }
  URL.revokeObjectURL = (url) => void released.push(url)
})

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

async function show(...paths: string[]) {
  const place = document.body.appendChild(document.createElement('div'))
  const root = createRoot(place)
  roots.push(root)
  await act(async () => root.render(<MediaContext.Provider value={source}>{paths.map((path) => <MediaView key={path} path={path} />)}</MediaContext.Provider>))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  return { place, root, shown: () => Array.from(place.querySelectorAll('img'), (image) => addresses.get(image.getAttribute('src')!)) }
}

function picture(path: string): Blob {
  const blob = new Blob([path], { type: 'image/png' })
  registerDemoFile(path, async () => blob)
  return blob
}

it('shows the copy, never the whole picture, at the size the whole one asks for', async () => {
  const whole = picture('/a/big.png')
  const small = new Blob(['small'], { type: 'image/png' })
  const chat = await show('/a/big.png')
  expect(chat.shown()).toEqual([])
  const [worker] = PretendWorker.all
  expect(worker.asked.map(({ blob, density }) => [blob, density])).toEqual([[whole, 2]])
  await act(async () => worker.onmessage!({ data: { id: worker.asked[0].id, made: { blob: small, pixels: { width: 5120, height: 2880 } } } }))
  expect(chat.shown()).toEqual([small])
  expect(chat.place.querySelector('button')!.style.width).toBe('422px')
  // The whole one is let go of, and so is the worker with nothing left to do.
  expect(released.map((url) => addresses.get(url))).toContain(whole)
  expect(worker.ended).toBe(true)
  // Opened again, it's there at once and nothing is made twice.
  const again = await show('/a/big.png')
  expect(again.shown()).toEqual([small])
  expect(PretendWorker.all).toHaveLength(1)
})

it('shows the picture itself when there’s no copy to make, or making it fails', async () => {
  const [plain, broken] = [picture('/a/plain.png'), picture('/a/broken.png')]
  const chat = await show('/a/plain.png', '/a/broken.png')
  const [worker] = PretendWorker.all
  await act(async () => worker.onmessage!({ data: { id: worker.asked[0].id, made: null } }))
  expect(chat.shown()).toEqual([plain])
  expect(worker.ended).toBe(false)
  await act(async () => worker.onerror!())
  expect(chat.shown()).toEqual([plain, broken])
})
