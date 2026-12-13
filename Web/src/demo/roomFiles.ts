/**
 * Port of HermesKit/Stores/Demo+RoomFiles.swift: the files you sent the demo room, a picture drawn
 * here and a short checklist. Made up.
 */
import { keepRoomFile } from '@/model/rooms/roomFiles'
import type { RoomThread } from '@/model/rooms/RoomThread'

const imageId = 'att_0d3f6a1c9b2e4f5a8c7d6e5f4a3b2c1d'
const checklistId = 'att_7e6d5c4b3a2f1e0d9c8b7a6f5e4d3c2b'

const checklist = `# Launch checklist

- [x] Search behind a flag
- [ ] Migration on staging
- [ ] Post read by Scribe
- [ ] Pricing page unchanged
`

/** About what the drawn picture comes to; the room's tile shows the size the message names. */
const heroSize = 9_400

/** `groups.send`'s `attachments` for the demo's post. */
export const demoRoomFiles = [
  { attachment_id: imageId, kind: 'image', name: 'launch-hero.png', size: heroSize, mime: 'image/png' },
  { attachment_id: checklistId, kind: 'file', name: 'launch-checklist.md', size: new TextEncoder().encode(checklist).length, mime: 'text/markdown' }
]

/** A wide gradient with a search bar, as PNG. */
async function hero(): Promise<Blob> {
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas')
  const context = canvas?.getContext('2d')
  if (!canvas || !context) throw new Error('This browser couldn’t make the demo’s file.')
  canvas.width = 640
  canvas.height = 360
  const gradient = context.createLinearGradient(0, 360, 640, 0)
  gradient.addColorStop(0, 'rgb(110, 122, 255)')
  gradient.addColorStop(1, 'rgb(13, 166, 232)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 640, 360)
  context.fillStyle = 'rgba(255, 255, 255, 0.92)'
  context.beginPath()
  context.roundRect(120, 156, 400, 48, 24)
  context.fill()
  context.strokeStyle = 'rgb(115, 115, 115)'
  context.lineWidth = 4
  context.beginPath()
  context.arc(150, 180, 10, 0, Math.PI * 2)
  context.moveTo(157, 189)
  context.lineTo(166, 198)
  context.stroke()
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This browser couldn’t make the demo’s file.'))), 'image/png'))
}

/** The room has the files' bytes, as the Mac's demo room has them downloaded. */
export function keepDemoRoomFiles(room: RoomThread) {
  const made = hero()
  // A browser without a canvas shows the picture by name; nothing to report.
  made.catch(() => undefined)
  keepRoomFile(room, imageId, made)
  keepRoomFile(room, checklistId, new Blob([checklist], { type: 'text/markdown' }))
}
