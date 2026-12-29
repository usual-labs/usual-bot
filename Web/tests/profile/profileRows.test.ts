/** The profile's rows. */
import { describe, expect, it } from 'vitest'
import { arrangeRows, countWords } from '@/features/profile/ProfileRows'
import { skillsOn } from '@/features/profile/MachinePage'
import { SkillList } from '@/model/skills/SkillList'

const rows = ['routines', 'skills', 'apps', 'vault', 'allowed', 'machine'].map((id) => ({ id }))

describe('the profile’s rows', () => {
  it('puts Skills, Allowed and Machine last', () => {
    expect(arrangeRows(rows).map((row) => row.id)).toEqual(['routines', 'apps', 'vault', 'skills', 'allowed', 'machine'])
  })

  it('says None rather than 0', () => {
    expect(countWords(0)).toBe('None')
    expect(countWords(3)).toBe('3')
  })

  it('counts the skills a Bot can use on Machine, once they’ve loaded', () => {
    const list = new SkillList('atlas', () => null)
    expect(skillsOn(list)).toBeNull()
    list.showDemo([
      { name: 'a', description: '', category: '', enabled: true, usage: 0, provenance: 'bundled' },
      { name: 'b', description: '', category: '', enabled: false, usage: 0, provenance: 'bundled' }
    ])
    expect(skillsOn(list)).toBe(1)
  })
})
