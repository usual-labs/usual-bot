/** Which one thing a Bot's chat says it's doing, and what there is to do about it. */
import { describe, expect, it } from 'vitest'
import { chooseStatus, spokenStatus, type StatusFacts, statusDetail } from '@/model/chat/chatStatus'

const rest: StatusFacts = { link: null, needsYou: false, hasCard: false, isMakingRoom: false, reply: null, goal: null, goalPhase: null, work: null }
const goal = { turnsUsed: 3, turnsAllowed: 20 }
const everything: StatusFacts = { link: 'noNetwork', needsYou: true, hasCard: true, isMakingRoom: true, reply: { text: 'Working', since: 1 }, goal, goalPhase: 'working', work: { since: 1 } }

describe('chooseStatus', () => {
  it('is nothing at rest', () => expect(chooseStatus(rest)).toBeNull())

  it('says the first that applies, and the next once that’s over', () => {
    const kinds = [everything, { link: null }, { needsYou: false }, { reply: null }, { isMakingRoom: false }, { goal: null }, { work: null }]
    let facts = everything
    expect(kinds.map((over) => chooseStatus((facts = { ...facts, ...over }))?.words ?? null)).toEqual(['No network', 'Needs you', 'Working', 'Making room…', 'Goal', 'Running in background', null])
  })

  it('stops the reply, or the goal it’s for', () => {
    const reply = { text: 'Typing', since: 1 }
    expect(chooseStatus({ ...rest, reply })).toMatchObject({ kind: 'typing', aside: null, action: 'stopReply' })
    expect(chooseStatus({ ...rest, reply, goal, goalPhase: 'working' })).toMatchObject({ kind: 'typing', aside: 'Goal 3 of 20', action: 'stopGoal' })
  })

  it('offers to show what waits on you only when it’s in the chat', () => {
    expect(chooseStatus({ ...rest, needsYou: true, hasCard: true })?.action).toBe('showAsk')
    expect(chooseStatus({ ...rest, needsYou: true })?.action).toBeNull()
  })

  it('leaves a goal that isn’t going to its bar', () => {
    expect(chooseStatus({ ...rest, goal, goalPhase: 'waiting' })?.kind).toBe('goalWaiting')
    expect(chooseStatus({ ...rest, goal, goalPhase: 'done' })).toBeNull()
  })

  it('puts its time and the goal after its words', () => {
    const status = chooseStatus({ ...rest, reply: { text: 'Working', since: 1 }, goal, goalPhase: 'working' })!
    expect(statusDetail(status, 130)).toBe('2m · Goal 3 of 20')
    expect(statusDetail(status, null)).toBe('Goal 3 of 20')
    expect(spokenStatus(status, null)).toBe('Working, Goal 3 of 20')
  })
})
