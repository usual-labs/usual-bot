/** What the choices for shading do, in Settings › Labs: a chat isn't in sight there. */
import type { Level } from '@/model/chat/shades/replyLevels'

const lines: ReadonlyArray<[string, Level]> = [
  ['Should I publish the new page today?', 'key'],
  ['It loads in half the time.', 'useful'],
  ['I made the pictures smaller.', 'plain'],
  ['It was a fun one.', 'quiet']
]

export const shadeExample = { text: lines.map(([line]) => line).join(' '), sentences: lines.map(([line]) => line), levels: lines.map(([, level]) => level) }
