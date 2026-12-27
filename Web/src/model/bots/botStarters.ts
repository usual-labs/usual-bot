/**
 * Port of UsualUI/Profile/BotStarters.swift: what a new Bot can be for, the chips of "What should
 * it help with?". Each fills in a name from the drawn characters, that character as its picture,
 * and a one-line role, which becomes the Bot's description as New Bot's "What it's for" does. An
 * empty chat offers the role's three things to try: fixed text, not a model call.
 */
import { agentColors, avatarStyle } from '@/components/avatar/avatarStyle'
import { botName, botNameProblem } from '@/model/roster/botName'

export interface BotStarter {
  id: 'inbox' | 'research' | 'writing' | 'coding' | 'home' | 'chat'
  /** The chip's label. */
  title: string
  /** The characters it's named after, first choice first; the next one is used when a Bot already has the name. */
  characters: string[]
  role: string
  /** Three things to try in an empty chat. */
  suggestions: string[]
}

export const botStarters: BotStarter[] = [
  {
    id: 'inbox',
    title: 'Inbox & calendar',
    characters: ['kite', 'tally', 'dot'],
    role: 'Keeps your inbox and calendar in order.',
    suggestions: ['What’s on my calendar this week?', 'Sum up my unread email', 'Find a time for a call on Friday']
  },
  {
    id: 'research',
    title: 'Research',
    characters: ['pip', 'sift', 'lumen'],
    role: 'Finds things out and sums them up.',
    suggestions: ['Compare two phones for me', 'Sum up a link I paste', 'What’s new in AI this week?']
  },
  {
    id: 'writing',
    title: 'Writing',
    characters: ['quill', 'fable', 'vellum'],
    role: 'Helps you write and polish.',
    suggestions: ['Tighten a paragraph I paste', 'Draft a polite no to an invite', 'Give me three titles for a post']
  },
  {
    id: 'coding',
    title: 'Coding',
    characters: ['tinker', 'sprocket', 'toggle'],
    role: 'Writes, explains and fixes code.',
    suggestions: ['Explain some code I paste', 'Write a script to rename my photos', 'Why does this error happen?']
  },
  {
    id: 'home',
    title: 'Home & errands',
    characters: ['moss', 'sprig', 'bento'],
    role: 'Plans meals, lists and errands.',
    suggestions: ['Plan three easy dinners', 'Make a packing list for a weekend away', 'Make this week’s shopping list']
  },
  {
    id: 'chat',
    title: 'Just chat',
    characters: ['finch', 'echo', 'nova'],
    role: 'Here to talk things through.',
    suggestions: ['Tell me something surprising', 'Help me think through a decision', 'What can you do?']
  }
]

const capitalized = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/** The name and character to fill in: the first character whose name no Bot has, else the first one numbered ("Pip 2"). */
export function pickStarter(starter: BotStarter, taken: Set<string>): { name: string; character: string } {
  const free = (name: string) => botNameProblem(botName(name), taken) === null
  for (const character of starter.characters) if (free(capitalized(character))) return { name: capitalized(character), character }
  const first = starter.characters[0]
  let number = 2
  while (!free(`${capitalized(first)} ${number}`)) number += 1
  return { name: `${capitalized(first)} ${number}`, character: first }
}

/** The starter a Bot was made from, by its description: a Bot whose role was changed, or one made outside the app, has none. */
export function starterMatching(description: string | null | undefined): BotStarter | null {
  const text = description?.trim()
  if (!text) return null
  return botStarters.find((starter) => starter.role === text) ?? null
}

/** What an empty chat with a Bot described as `description` offers to try: "Just chat"'s for one no starter made. */
export function starterSuggestions(description: string | null | undefined): string[] {
  return (starterMatching(description) ?? botStarters[botStarters.length - 1]).suggestions
}

/** A character's colour at 28% over white. */
export function starterFill(character: string): string {
  const tint = agentColors[avatarStyle(character).paletteIndex]
  const mix = (shift: number) => Math.round(255 * (1 - 0.28 * (1 - ((tint >> shift) & 0xff) / 255)))
  return `rgb(${mix(16)} ${mix(8)} ${mix(0)})`
}

/**
 * The character drawn as the app draws a face (`AgentAvatar`): on its colour at 28% over white, a
 * little larger than the circle so it fills it. A square PNG data URL, for Create to upload, so the
 * Bot wears it in every app. `null` if the art can't be drawn.
 */
export async function starterPicture(character: string, artURL: string | undefined): Promise<string | null> {
  if (!artURL || typeof document === 'undefined') return null
  const art = new Image()
  art.src = artURL
  try {
    await art.decode()
  } catch {
    return null
  }
  const edge = 512
  const canvas = document.createElement('canvas')
  canvas.width = edge
  canvas.height = edge
  const context = canvas.getContext('2d')
  if (!context) return null
  context.fillStyle = starterFill(character)
  context.fillRect(0, 0, edge, edge)
  context.imageSmoothingQuality = 'high'
  const side = edge * 1.15
  const inset = (edge - side) / 2
  context.drawImage(art, inset, inset, side, side)
  return canvas.toDataURL('image/png')
}
