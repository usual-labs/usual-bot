/** The times of replies a compaction stored again. */
import { describe, expect, it } from 'vitest'
import { parseHistory } from '@/model/chat/transcriptItem'

const times = (rows: Array<[role: string, timestamp?: number]>) => parseHistory(rows.map(([role, timestamp]) => ({ role, text: role, timestamp }))).map(({ timestamp }) => timestamp)

describe('replies a compaction stamped with its own time', () => {
  it('take the time of what they answer, the newest too', () => {
    expect(times([['user', 100], ['tool', 900], ['assistant', 900], ['user', 200], ['assistant', 900]])).toEqual([100, 100, 100, 200, 200])
  })

  it('take the next known time when nothing comes before them', () => {
    expect(times([['assistant', 900], ['user', 200], ['assistant', 900], ['user', 300]])).toEqual([200, 200, 200, 300])
  })

  it('are told apart from each compaction’s', () => {
    expect(times([['user', 100], ['assistant', 500], ['user', 200], ['assistant', 500], ['user', 600], ['assistant', 900], ['user', 700], ['assistant', 900]])).toEqual([100, 100, 200, 200, 600, 600, 700, 700])
  })
})

it('are told by the instant they were stored, each a microsecond after the last', () => {
  expect(times([['user', 1798658382.94], ['tool', 1798678917.4470158], ['assistant', 1798678917.4470167], ['user', 1798673463.433], ['assistant', 1798678917.447072], ['user', 1798678841.658], ['assistant', 1798678934.69]])).toEqual([
    1798658382.94, 1798658382.94, 1798658382.94, 1798673463.433, 1798673463.433, 1798678841.658, 1798678934.69
  ])
})

describe('real times', () => {
  it('stay when a message waited behind a reply, so its time is the earlier one', () => {
    expect(times([['user', 100], ['assistant', 300], ['user', 200], ['assistant', 400]])).toEqual([100, 300, 200, 400])
  })

  it('stay when one turn stored several rows at once, or a row has none', () => {
    expect(times([['user', 100], ['tool', 300], ['assistant', 300], ['user', undefined], ['assistant', 400]])).toEqual([100, 300, 300, undefined, 400])
  })
})
