/**
 * Port of `AttachmentLoader` in UsualUI/Thread/Attachments.swift and UsualUI/Thread/PastedAttachments.swift,
 * for a browser: what a paste, a drop or the file picker hands over, as attachments for the next
 * message. Uploading is the chat's (`ChatThread.sendWithAttachments`).
 */
import { uuid } from '@/gateway/json'
import { type Attachment, attachmentKind, sizeLimit } from '@/model/chat/attachment'
import { attachmentNotice, type AttachmentProblem } from '@/model/chat/attachmentNotice'
import { watch } from '@/model/watch/watch'

/** The parts of a `DataTransfer` (clipboard or drop) read here, so tests can hand one over. */
export interface Transfer {
  files: ArrayLike<File>
  types: readonly string[]
  getData(format: string): string
}

/** Image types a browser pastes on their own, and the name the Mac gives a pasted one. */
const imageExtensions: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/tiff': 'tiff'
}

const isImage = (file: File) => file.type.startsWith('image/')

/**
 * What a paste attaches: copied files, else an image copied on its own. Text wins over an image:
 * Numbers, Excel and Word copy a picture of the text beside it, and that should paste as text. A
 * browser gives a file copied in Finder as the file with its name as text, which isn't that.
 * `null` leaves the paste to the field.
 */
export function pastedFiles(transfer: Transfer): File[] | null {
  const files = Array.from(transfer.files)
  if (files.length === 0) return null
  if (files.some((file) => !isImage(file))) return files
  if (!transfer.types.includes('text/plain')) return files
  const text = transfer.getData('text/plain').trim()
  const names = files.map((file) => file.name)
  const namesFiles = text !== '' && text.split(/\r?\n/).every((line) => names.some((name) => line.trim().endsWith(name)))
  return namesFiles ? files : null
}

/** Whether a drag carries files: only those can land on the chat. */
export function carriesFiles(transfer: Pick<Transfer, 'types'> | null): boolean {
  return !!transfer && transfer.types.includes('Files')
}

/**
 * What was dropped: the files, in order, and the names of folders among them. The browser says which
 * are folders only while the drop happens; one that can't gives them as empty, typeless entries.
 */
export function droppedFiles(transfer: Transfer & { items?: ArrayLike<Pick<DataTransferItem, 'kind' | 'webkitGetAsEntry'>> }): { files: File[]; folders: string[] } {
  const entries = Array.from(transfer.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.() ?? null)
  const files: File[] = []
  const folders: string[] = []
  Array.from(transfer.files).forEach((file, index) => {
    // One entry per file, in the same order.
    const entry = entries.length === transfer.files.length ? entries[index] : null
    const isFolder = entry ? entry.isDirectory : file.type === '' && file.size === 0 && !/\.[^./]+$/.test(file.name)
    if (isFolder) folders.push(file.name)
    else files.push(file)
  })
  return { files, folders }
}

/**
 * The name a file goes by. A pasted screenshot comes as `image.png` from every browser, which the
 * Mac calls `Image.png`; a camera photo keeps its own.
 */
export function attachmentName(file: File, pasted = false): string {
  const ext = imageExtensions[file.type]
  if (pasted && ext && (file.name === '' || /^image\.\w+$/i.test(file.name))) return `Image.${ext}`
  if (file.name !== '') return file.name
  return ext ? `Image.${ext}` : 'File'
}

/**
 * A page photographed with Scan Document: `Scan.jpg`, as the iPhone names its scan `Scan.pdf`
 * (UsualUI/Thread/DocumentScan.swift). The browser's camera takes one photo, with no page
 * detection or text read on the device, so it goes as a picture the Bot reads itself.
 */
export function scannedName(name: string): string {
  const dot = name.lastIndexOf('.')
  return `Scan.${dot > 0 ? name.slice(dot + 1).toLowerCase() : 'jpg'}`
}

/** Types a Bot can't look at as images, which become JPEG when this browser can read them (the Mac turns HEIC and TIFF into JPEG). */
const converted = new Set(['image/heic', 'image/heif', 'image/tiff'])

/** A HEIC or TIFF photo as JPEG, where this browser can decode it (Safari can); otherwise as it is, which goes as a file. */
async function asJPEG(file: File, name: string): Promise<{ name: string; data: Blob }> {
  if (!converted.has(file.type) || typeof createImageBitmap !== 'function' || typeof document === 'undefined') return { name, data: file }
  try {
    const bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
    bitmap.close()
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!jpeg) return { name, data: file }
    return { name: name.replace(/\.[^.]+$/, '') + '.jpg', data: jpeg }
  } catch {
    return { name, data: file }
  }
}

/** Files picked, pasted or dropped, ready to go with the next message. */
export async function attachmentsFrom(files: readonly File[], pasted = false): Promise<Attachment[]> {
  return Promise.all(
    files.map(async (file) => {
      const { name, data } = await asJPEG(file, attachmentName(file, pasted))
      return { id: uuid(), name, data }
    })
  )
}

/** What a drop or a paste added, and why the rest of it wasn't. */
export interface AttachmentIntake {
  attachments: Attachment[]
  notice: string | null
}

/**
 * Reads what was dropped or pasted, at once and whole: a screenshot dragged from macOS's floating
 * thumbnail is a file the system deletes as soon as the drop is over, so reading it when the message
 * goes would find nothing. A file over the limit isn't read at all: a screen recording can be
 * gigabytes. `limit` is the most any one file may take there (a room takes less than a chat).
 */
export async function takeIn(files: readonly File[], { folders = [], pasted = false, limit = Infinity }: { folders?: readonly string[]; pasted?: boolean; limit?: number } = {}): Promise<AttachmentIntake> {
  const problems: AttachmentProblem[] = folders.map((name) => ({ name, reason: { kind: 'folder' } }))
  const read = await Promise.all(
    files.map(async (file): Promise<Attachment | AttachmentProblem> => {
      const name = attachmentName(file, pasted)
      const most = Math.min(limit, sizeLimit({ name }))
      if (file.size > most) return { name, reason: { kind: 'tooLarge', limit: most } }
      try {
        const kept = new File([await file.arrayBuffer()], file.name, { type: file.type })
        const [attachment] = await attachmentsFrom([kept], pasted)
        const room = Math.min(limit, sizeLimit(attachment))
        return attachment.data.size > room ? { name, reason: { kind: 'tooLarge', limit: room } } : attachment
      } catch {
        return { name, reason: { kind: 'unreadable' } }
      }
    })
  )
  const attachments: Attachment[] = []
  for (const each of read) {
    if ('reason' in each) problems.push(each)
    else attachments.push(each)
  }
  watch('attach.read', { attached: attachments.length, failed: problems.map((problem) => problem.reason.kind).join(',') || 'none' })
  return { attachments, notice: attachmentNotice(problems) }
}

/** "Over the 25 MB limit", for a file the gateway would refuse; `null` when it fits. */
export function tooLargeNote(attachment: Attachment): string | null {
  const limit = sizeLimit(attachment)
  if (attachment.data.size <= limit) return null
  return `Over the ${Math.floor(limit / 1024 / 1024)} MB limit for ${attachmentKind(attachment) === 'image' ? 'pictures' : 'files'}.`
}
