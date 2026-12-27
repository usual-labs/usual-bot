/** Port of UsualUITests/PicturePileTests.swift (src/model/chat/picturePile.ts). */
import { describe, expect, it } from 'vitest'
import { gatherPictures, pictureSize, pileRoom, turnedCards } from '@/model/chat/picturePile'

const gathered = (parts: string) => gatherPictures([...parts], (part) => part === 'p').map((run) => (run.kind === 'pile' ? `[${run.parts.length}]` : run.part)).join('')

describe('pictures that came together', () => {
  it('pile when there are two or more next to each other', () => {
    expect(gathered('wppw')).toBe('w[2]w')
    expect(gathered('wpw')).toBe('wpw')
    expect(gathered('pppwp')).toBe('[3]wp')
    expect(gathered('')).toBe('')
  })

  it('show at most two cards behind the first', () => {
    expect(turnedCards(1)).toEqual([])
    expect(turnedCards(2).map((card) => card.picture)).toEqual([1])
    expect(turnedCards(9).map((card) => card.picture)).toEqual([2, 1])
  })

  it('leave room for the turned corners, and none for a picture alone', () => {
    expect(pileRoom({ width: 420, height: 280 }, 1)).toEqual({ above: 0, below: 0 })
    const room = pileRoom({ width: 420, height: 280 }, 3)
    expect(room.above).toBeGreaterThan(14)
    expect(room.below).toBeGreaterThan(room.above)
  })

  it('are never bigger than a message’s picture, nor drawn past their own size', () => {
    expect(pictureSize({ width: 1600, height: 900 })).toEqual({ width: 420, height: 236 })
    expect(pictureSize({ width: 80, height: 60 })).toEqual({ width: 80, height: 60 })
    expect(pictureSize(null)).toEqual({ width: 240, height: 160 })
  })
})
