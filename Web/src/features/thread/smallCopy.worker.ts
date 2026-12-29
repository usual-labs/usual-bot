/** Makes the small copies (`chatPicture.ts`), away from the page: unpacking a big picture takes long enough to hold up scrolling. */
import { isMoving, smallSize } from '@/model/chat/smallPicture'
import type { CopyAnswer, CopyRequest } from '@/features/thread/chatPicture'

let last: Promise<unknown> = Promise.resolve()

// One at a time: each takes its whole size in memory while it's made.
onmessage = ({ data }: MessageEvent<CopyRequest>) => {
  last = last.then(async () => {
    const answer: CopyAnswer = { id: data.id, made: await make(data).catch(() => null) }
    postMessage(answer)
  })
}

async function make({ blob, density }: CopyRequest): Promise<CopyAnswer['made']> {
  if (isMoving(new Uint8Array(await blob.slice(0, 4096).arrayBuffer()))) return null
  const whole = await createImageBitmap(blob)
  try {
    const pixels = { width: whole.width, height: whole.height }
    const size = smallSize(pixels, density)
    if (!size) return null
    // Not drawn on a canvas: Chromium keeps what it draws there for five minutes, up to 512 MB of whole pictures.
    const small = await createImageBitmap(whole, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' })
    const canvas = new OffscreenCanvas(size.width, size.height)
    canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(small)
    return { blob: await canvas.convertToBlob(blob.type === 'image/jpeg' ? { type: 'image/jpeg', quality: 0.92 } : { type: 'image/png' }), pixels }
  } finally {
    whole.close()
  }
}
