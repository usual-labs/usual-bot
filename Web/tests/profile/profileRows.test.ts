/** The profile's rows in the Simple and Advanced views (UsualUI/Profile/ProfileRows.swift). */
import { describe, expect, it } from 'vitest'
import { arrangeRows, countWords } from '@/features/profile/ProfileRows'
import { skillsOn } from '@/features/profile/MachinePage'
import { SkillList } from '@/model/skills/SkillList'

const rows = ['routines', 'skills', 'apps', 'vault', 'allowed', 'machine'].map((id) => ({ id }))

describe('the profile’s rows', () => {
  it('folds Skills, Allowed and Machine under Advanced in the Simple view, keeping the Vault', () => {
    const { main, folded } = arrangeRows(rows, false)
    expect(main.map((row) => row.id)).toEqual(['routines', 'apps', 'vault'])
    expect(folded.map((row) => row.id)).toEqual(['skills', 'allowed', 'machine'])
  })

  it('folds only the pages the profile has', () => {
    const { folded } = arrangeRows(
      rows.filter((row) => row.id !== 'allowed'),
      false
    )
    expect(folded.map((row) => row.id)).toEqual(['skills', 'machine'])
  })

  it('shows every row in the Advanced view', () => {
    expect(arrangeRows(rows, true)).toEqual({ main: rows, folded: [] })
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
