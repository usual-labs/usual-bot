/**
 * Port of `MarkupLayer` and `MarkupRendering` in UsualUI/Pictures/Markup.swift: the marks drawn
 * over a picture, in the same proportions in the editor and in the picture that's sent, so what you
 * see is what the Bot gets.
 */
import { markedName, type MarkPoint, type Markup } from '@/model/chat/markup'

/** The marks' red. */
export const markupInk = 'rgb(237 51 51)'
/** The longest side of a marked-up picture: plenty for the Bot to read, and small to send. */
export const markupMaxPixels = 2048

/** Draws `markup`, and the line being drawn now, over a picture `width` × `height` already on `context`. */
export function drawMarkup(context: CanvasRenderingContext2D, width: number, height: number, markup: Markup, drawing: readonly MarkPoint[] = []) {
  const unit = Math.max(width, height)
  const line = Math.max(unit * 0.006, 2)
  const place = (point: MarkPoint) => [point.x * width, point.y * height] as const
  context.save()
  context.fillStyle = markupInk
  context.strokeStyle = markupInk
  context.lineWidth = line
  context.lineCap = 'round'
  context.lineJoin = 'round'
  for (const stroke of [...markup.strokes, drawing]) {
    if (stroke.length === 0) continue
    if (stroke.length === 1) {
      const [x, y] = place(stroke[0])
      context.beginPath()
      context.arc(x, y, line, 0, Math.PI * 2)
      context.fill()
      continue
    }
    context.beginPath()
    stroke.forEach((point, index) => {
      const [x, y] = place(point)
      if (index === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    })
    context.stroke()
  }
  const radius = Math.max(unit * 0.022, 11)
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.font = `700 ${radius * 1.1}px ui-rounded, system-ui, sans-serif`
  markup.pins.forEach((pin, index) => {
    const [x, y] = place(pin.point)
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fillStyle = markupInk
    context.fill()
    context.lineWidth = radius * 0.15
    context.strokeStyle = 'white'
    context.stroke()
    context.fillStyle = 'white'
    context.fillText(String(index + 1), x, y + radius * 0.05)
  })
  context.restore()
}

/** The picture, at most `markupMaxPixels` on its longest side; `null` when this browser can't read it. */
export async function decodePicture(data: Blob): Promise<ImageBitmap | null> {
  try {
    const full = await createImageBitmap(data)
    const scale = Math.min(1, markupMaxPixels / Math.max(full.width, full.height))
    if (scale === 1) return full
    const smaller = await createImageBitmap(full, { resizeWidth: Math.round(full.width * scale), resizeHeight: Math.round(full.height * scale), resizeQuality: 'high' })
    full.close()
    return smaller
  } catch {
    return null
  }
}

/** The picture with its marks drawn in, as PNG when it was one and JPEG otherwise, and its new name; `null` when it can't be drawn. */
export async function renderMarkup(picture: ImageBitmap, markup: Markup, name: string): Promise<{ data: Blob; name: string } | null> {
  const canvas = document.createElement('canvas')
  canvas.width = picture.width
  canvas.height = picture.height
  const context = canvas.getContext('2d')
  if (!context) return null
  context.drawImage(picture, 0, 0)
  drawMarkup(context, canvas.width, canvas.height, markup)
  const named = markedName(name)
  const data = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, named.png ? 'image/png' : 'image/jpeg', 0.9))
  return data ? { data, name: named.name } : null
}
