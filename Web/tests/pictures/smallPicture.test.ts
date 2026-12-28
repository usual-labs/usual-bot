/** When a chat shows a small copy of a picture, and how small (smallPicture.ts). */
import { describe, expect, it } from 'vitest'
import { isMoving, smallSize } from '@/model/chat/smallPicture'

const bytes = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0))

describe('a small copy', () => {
  it('fits what a chat gives a picture, at the screen’s own sharpness', () => {
    expect(smallSize({ width: 5120, height: 2880 }, 2)).toEqual({ width: 840, height: 473 })
    expect(smallSize({ width: 1290, height: 2796 }, 3)).toEqual({ width: 498, height: 1080 })
  })

  it('isn’t made when it would save little', () => {
    expect(smallSize({ width: 840, height: 473 }, 2)).toBeNull()
    expect(smallSize({ width: 960, height: 540 }, 2)).toBeNull()
    expect(smallSize({ width: 0, height: 0 }, 2)).toBeNull()
  })

  it('is never thinner than a point', () => {
    expect(smallSize({ width: 10, height: 40_000 }, 2)).toEqual({ width: 1, height: 720 })
  })

  it('isn’t made of one that moves', () => {
    expect(isMoving(bytes('GIF89a…'))).toBe(true)
    expect(isMoving(bytes('RIFF....WEBPVP8X\x0a\0\0\0\x02'))).toBe(true)
    expect(isMoving(bytes('RIFF....WEBPVP8X\x0a\0\0\0\x10'))).toBe(false)
    expect(isMoving(bytes('\x89PNG\r\n\x1a\n\0\0\0\rIHDR.............\0\0\0\x08acTL'))).toBe(true)
    expect(isMoving(bytes('\x89PNG\r\n\x1a\n\0\0\0\rIHDR.............\0\0\0\x08IDAT'))).toBe(false)
    expect(isMoving(bytes(''))).toBe(false)
  })
})
