/**
 * Port of HermesKit/Roster/BotPictureFile.swift.
 *
 * A picture you chose for a Bot, made ready for `profiles.set_asset`: the middle square, 256 px, as
 * PNG, as the official app uploads it. That size also keeps it apart from the 160 px still the
 * official app saves of its drawn face (`isDrawnFace`). The browser turns a sideways phone photo
 * upright as it decodes (`imageOrientation: 'from-image'`), as ImageIO's thumbnail does on the Mac.
 */

export const pictureEdge = 256

/** The middle square of a `width` × `height` image: where to cut from. */
export function middleSquare(width: number, height: number): { x: number; y: number; side: number } {
  const side = Math.min(width, height)
  return { x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), side }
}

/** A PNG data URL of the picture's middle square at 256 px, or `null` when the browser can't read it as an image. */
export async function preparePicture(file: Blob): Promise<string | null> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return null
  }
  try {
    const { x, y, side } = middleSquare(bitmap.width, bitmap.height)
    if (side <= 0) return null
    const canvas = document.createElement('canvas')
    canvas.width = pictureEdge
    canvas.height = pictureEdge
    const context = canvas.getContext('2d')
    if (!context) return null
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, x, y, side, side, 0, 0, pictureEdge, pictureEdge)
    const data = canvas.toDataURL('image/png')
    return data.startsWith('data:image/png;base64,') ? data : null
  } finally {
    bitmap.close()
  }
}
