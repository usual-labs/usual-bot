/** Each Bot's colour and model line in a room, and how a room file's size reads. */
import { describe, expect, it } from 'vitest'
import { contrastOnDark, memberColor, readableOnDark } from '@/features/rooms/memberColor'
import { modelLine } from '@/features/rooms/memberModel'
import { fileSizeWords } from '@/features/rooms/RoomMessageParts'
import { makeContact } from '@/model/contact'
import type { BotPlan } from '@/model/usage/PlanLimitOverview'

describe('a member’s colour', () => {
  it('lightens a dark colour until the dark pane reads it, and leaves a light one', () => {
    const navy = { red: 0.05, green: 0.05, blue: 0.3 }
    expect(contrastOnDark(navy)).toBeLessThan(4.5)
    expect(contrastOnDark(readableOnDark(navy))).toBeGreaterThanOrEqual(4.5)
    const yellow = { red: 1, green: 0.85, blue: 0.2 }
    expect(readableOnDark(yellow)).toEqual(yellow)
  })

  it('takes the Bot’s own colour, darkened for the light pane', () => {
    const color = memberColor({ id: 'atlas', tint: '#ffd400' })
    expect(color.dark).toBe('rgb(255 212 0)')
    expect(color.light).not.toBe(color.dark)
  })
})

describe('a member’s model line', () => {
  const plan = (model?: string): BotPlan => ({ provider: { slug: 'anthropic' } as BotPlan['provider'], model })

  it('names the profile’s own model first', () => {
    const forge = makeContact({ id: 'forge', name: 'Forge', details: { profile: 'forge', model: 'anthropic/claude-sonnet-5-5', provider: 'anthropic' } })
    expect(modelLine(forge, plan('claude-opus-5-5'))).toBe('Claude Sonnet 5.5 · anthropic')
  })

  it('falls back to what the gateway runs it on, then to the gateway’s default', () => {
    const atlas = makeContact({ id: 'atlas', name: 'Atlas' })
    expect(modelLine(atlas, plan('claude-opus-5-5'))).toBe('Claude Opus 5.5 · anthropic')
    expect(modelLine(atlas, plan())).toBe('The gateway’s default model')
    expect(modelLine(atlas, undefined)).toBe('The gateway’s default model')
  })
})

it('says a file’s size as a file browser does', () => {
  expect(fileSizeWords(129)).toBe('129 bytes')
  expect(fileSizeWords(9_400)).toBe('9 KB')
  expect(fileSizeWords(2_450_000)).toBe('2.5 MB')
  expect(fileSizeWords(15_000_000)).toBe('15 MB')
})
