/** Port of UsualUITests/SlashMenuTests.swift, with the web's menu rules (src/features/composer/slash.ts). */
import { describe, expect, it } from 'vitest'
import { commandSuggestions, complete, type Mention, matchingCommands, menuFor, returnPicks, roomSkillCommands, slashWord } from '@/features/composer/slash'
import type { SlashCommand } from '@/model/chat/slashCommand'

const commands: SlashCommand[] = [
  { name: '/web-research', description: '', kind: 'skill' },
  { name: '/release-notes', description: '', kind: 'skill' },
  { name: '/retry', description: '', kind: 'command' },
  { name: '/research-brief', description: '', kind: 'skill' }
]

const mentions: Mention[] = [
  { id: 'forge', name: 'Forge', contact: null },
  { id: 'scout', name: 'Scout', contact: null }
]

describe('matchingCommands', () => {
  // Hermes's ranking, not the Mac's: any word of a name can start with the query (`web-research`
  // for `re`), names come before descriptions, and ties keep the list's order.
  it('ranks as the official app does', () => {
    expect(matchingCommands(commands, 're').map((command) => command.name)).toEqual(['/web-research', '/release-notes', '/retry', '/research-brief'])
    expect(matchingCommands(commands, 'retry').map((command) => command.name)).toEqual(['/retry'])
    expect(matchingCommands(commands, 'research').map((command) => command.name)).toEqual(['/web-research', '/research-brief'])
    expect(matchingCommands(commands, '')).toHaveLength(4)
    expect(matchingCommands(commands, 'zzz')).toEqual([])
  })

  it('finds a skill by its description after the names', () => {
    const list: SlashCommand[] = [
      { name: '/brief', description: 'Summaries of long threads', kind: 'skill' },
      { name: '/summaries', description: '', kind: 'skill' }
    ]
    expect(matchingCommands(list, 'summar').map((command) => command.name)).toEqual(['/summaries', '/brief'])
  })
})

describe('slashWord', () => {
  it('opens the menu for a slash word anywhere', () => {
    expect(slashWord('/')).toBe('')
    expect(slashWord('/rel')).toBe('rel')
    expect(slashWord('clean this up with /cle')).toBe('cle')
    expect(slashWord('first line\n/web')).toBe('web')
  })

  it('stays shut for a finished word or a path', () => {
    expect(slashWord('/retry ')).toBeNull()
    expect(slashWord('see /usr/bin')).toBeNull()
    expect(slashWord('and/or')).toBeNull()
    expect(slashWord('')).toBeNull()
  })
})

describe('the menu', () => {
  it('closes once the one match is typed in full', () => {
    expect(commandSuggestions(commands, '/retry')).toEqual([])
    expect(commandSuggestions(commands, '/retr').map((command) => command.name)).toEqual(['/retry'])
  })

  it('reads past the newline a Return adds before the box submits', () => {
    expect(commandSuggestions(commands, '/retr\n').map((command) => command.name)).toEqual(['/retry'])
  })

  it('offers room members after @, by handle or name', () => {
    const names = (text: string) => menuFor(text, { commands: null, mentions, dismissedText: null }).map((item) => (item.kind === 'mention' ? item.mention.id : ''))
    expect(names('hi @')).toEqual(['forge', 'scout'])
    expect(names('hi @Sc')).toEqual(['scout'])
    expect(names('hi @scout and')).toEqual([])
  })

  it('stays closed after Escape until the text changes', () => {
    expect(menuFor('/re', { commands, mentions: [], dismissedText: '/re' })).toEqual([])
    expect(menuFor('/rel', { commands, mentions: [], dismissedText: '/re' })).toHaveLength(1)
  })

  it('completes the word being typed, with a space to type on', () => {
    expect(complete('please /rel', { kind: 'command', command: commands[1] })).toBe('please /release-notes ')
    expect(complete('ask @sc', { kind: 'mention', mention: mentions[1] })).toBe('ask @scout ')
  })

  it('lets Return send a name typed in full even while a longer one is offered', () => {
    const list: SlashCommand[] = [
      { name: '/status', description: '', kind: 'command' },
      { name: '/statusline', description: '', kind: 'command' }
    ]
    const [first] = menuFor('/status', { commands: list, mentions: [], dismissedText: null })
    expect(first).toEqual({ kind: 'command', command: list[0] })
    expect(returnPicks('/status', first)).toBe(false)
    expect(returnPicks('/sta', first)).toBe(true)
    expect(returnPicks('@sc', { kind: 'mention', mention: mentions[1] })).toBe(true)
  })
})

describe('roomSkillCommands', () => {
  it('shares the members’ skills in one menu, named with their Bots', () => {
    const result = roomSkillCommands([
      { member: { name: 'Atlas' }, skills: [{ name: 'web-research', description: 'Search the web', enabled: true }] },
      {
        member: { name: 'Forge' },
        skills: [
          { name: 'web-research', description: 'Search', enabled: true },
          { name: 'linkedin-post', description: 'Posts', enabled: false },
          { name: 'postgres-migrations', description: '', enabled: true }
        ]
      }
    ])
    expect(result).toEqual([
      { name: '/web-research', description: 'Atlas, Forge · Search the web', kind: 'skill' },
      { name: '/postgres-migrations', description: 'Forge', kind: 'skill' }
    ])
  })
})
