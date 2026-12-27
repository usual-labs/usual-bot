/**
 * Port of UsualUI/Pictures/PictureActions.swift and Files/FileActions: what a file you're looking at
 * can be handed to. Usual Bot Desktop has the Mac's Share menu and Preview; a browser shares where
 * it can, and downloads.
 */
import { desktop, isDesktop } from '@/lib/desktop'

/** What putting a file on this device is called: the app asks where. */
export const saveAsLabel = isDesktop ? 'Save As' : 'Download'

export function saveFile(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

const asFile = (blob: Blob, name: string) => new File([blob], name, { type: blob.type })

export function canShareFile(blob: Blob, name: string): boolean {
  if (desktop?.files) return true
  return typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [asFile(blob, name)] })
}

export async function shareFile(blob: Blob, name: string): Promise<void> {
  if (desktop?.files) return desktop.files.share(name, new Uint8Array(await blob.arrayBuffer()))
  // Closing the sheet without picking anything rejects; that's an answer, not a failure.
  await navigator.share({ files: [asFile(blob, name)] }).catch(() => undefined)
}

export const opensInPreview = desktop?.files !== undefined

export async function openInPreview(blob: Blob, name: string): Promise<void> {
  desktop?.files?.openInPreview(name, new Uint8Array(await blob.arrayBuffer()))
}

/** Desktop has the Mac open a file in its own app, or show it in Quick Look. */
export const opensInApp = desktop?.files?.open !== undefined
export const hasQuickLook = desktop?.files?.quickLook !== undefined

export async function openInApp(blob: Blob, name: string): Promise<void> {
  desktop?.files?.open?.(name, new Uint8Array(await blob.arrayBuffer()))
}

export async function quickLook(blob: Blob, name: string): Promise<void> {
  desktop?.files?.quickLook?.(name, new Uint8Array(await blob.arrayBuffer()))
}

export const canShareLink = desktop ? desktop.files?.shareLink !== undefined : typeof navigator !== 'undefined' && typeof navigator.share === 'function'

export function shareLink(address: string) {
  if (desktop) return desktop.files?.shareLink?.(address)
  // Closing the sheet without picking anything rejects; that's an answer, not a failure.
  void navigator.share({ url: address }).catch(() => undefined)
}

/**
 * Puts a picture on the clipboard as itself, so it pastes as a picture. Browsers take PNG, so
 * another kind is drawn into one first; handed over as a promise, which Safari needs to keep the click.
 */
export async function copyPicture(blob: Blob): Promise<boolean> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false
  const png = blob.type === 'image/png' ? Promise.resolve(blob) : asPNG(blob)
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    return true
  } catch {
    return false
  }
}

async function asPNG(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  return new Promise((resolve, reject) => canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('No PNG'))), 'image/png'))
}
