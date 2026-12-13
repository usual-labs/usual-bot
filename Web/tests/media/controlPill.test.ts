/** Port of the Mac's computer pill (ScreenView.swift's `controlPill`): nobody is in control of a computer that's off. */
import { describe, expect, it } from 'vitest'
import { controlPill } from '@/features/screen/controlPill'

describe('who’s in control of a Bot’s computer', () => {
  it('says the computer is off, whoever last had it', () => {
    expect(controlPill('agent', false, false, 'Atlas')).toEqual(['Computer off', 'secondary'])
    expect(controlPill('you', false, false, 'Atlas')).toEqual(['Computer off', 'secondary'])
  })

  it('names who has a computer that’s on, or not yet known to be off', () => {
    expect(controlPill('agent', true, false, 'Atlas')).toEqual(['Atlas is in control', 'secondary'])
    expect(controlPill('agent', true, true, 'Atlas')).toEqual(['Atlas is using it', 'online'])
    expect(controlPill('you', true, false, 'Atlas')).toEqual(['You’re in control', 'danger'])
    expect(controlPill('someoneElse', null, false, 'Atlas')).toEqual(['Someone else is in control', 'needsYou'])
  })
})
