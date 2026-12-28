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
    const canvas = size && new OffscreenCanvas(size.width, size.height)
    // Not on the graphics card, where the whole picture would have to go first. P3, or a screenshot's colours pale.
    const context = canvas?.getContext('2d', { willReadFrequently: true, colorSpace: 'display-p3' })
    if (!size || !canvas || !context) return null
    context.imageSmoothingQuality = 'high'
    context.drawImage(whole, 0, 0, size.width, size.height)
    return { blob: await canvas.convertToBlob(blob.type === 'image/jpeg' ? { type: 'image/jpeg', quality: 0.92 } : { type: 'image/png' }), pixels }
  } finally {
    whole.close()
  }
}
