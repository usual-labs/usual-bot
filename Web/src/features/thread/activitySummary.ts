/** Words for a Bot's tool calls. */
import type { ReplyStep } from '@/model/chat/replyTime'

type Category = 'read' | 'edit' | 'run' | 'search' | 'web' | 'other'

function category(tool: string): Category {
  switch (tool) {
    case 'read_file':
    case 'read_terminal':
    case 'skill_view':
    case 'skills_list':
      return 'read'
    case 'write_file':
    case 'patch':
      return 'edit'
    case 'terminal':
    case 'execute_code':
    case 'process_manage':
    case 'close_terminal':
      return 'run'
    case 'search_files':
    case 'session_search':
      return 'search'
    case 'web_search':
    case 'web_extract':
    case 'x_search':
      return 'web'
    default:
      return tool.startsWith('browser_') ? 'web' : 'other'
  }
}

/**
 * Short words for common tools outside the categories, so the step list's verb column holds one
 * word: "delegate task" broke over two lines there.
 */
const otherVerbs: Record<string, string> = {
  delegate_task: 'helper',
  skill_manage: 'skill',
  memory: 'memory',
  hindsight_retain: 'memory',
  hindsight_recall: 'memory',
  todo: 'to-do',
  todo_list: 'to-do',
  cronjob: 'routine',
  text_to_speech: 'speak',
  fish_speak: 'speak',
  vision_analyze: 'look',
  image_generate: 'image',
  computer_use: 'computer'
}

/** A short verb for one step in the expanded list. */
export function verb(tool: string): string {
  const kind = category(tool)
  return kind === 'other' ? (otherVerbs[tool] ?? tool.replaceAll('_', ' ')) : kind
}

/** What using a tool looks like while it runs. */
export function doing(tool: string): string {
  switch (category(tool)) {
    case 'read':
      return 'Reading'
    case 'edit':
      return 'Editing'
    case 'run':
      return 'Running a command'
    case 'search':
      return 'Searching'
    case 'web':
      return 'Browsing the web'
    default:
      return `Using ${tool.replaceAll('_', ' ')}`
  }
}

/** Steps of one kind, in words: "Ran 5 commands". */
export interface StepGroup {
  id: string
  words: string
  failed: number
  steps: ReplyStep[]
}

/** What each kind of step says, for one (with the file it was, when known) and for several. */
const groupWords: Record<string, (count: number, file: string | null) => string> = {
  read: (count, file) => (count > 1 ? `Read ${count} files` : `Read ${file ?? 'a file'}`),
  edit: (count, file) => (count > 1 ? `Edited ${count} files` : `Edited ${file ?? 'a file'}`),
  run: (count) => (count > 1 ? `Ran ${count} commands` : 'Ran a command'),
  search: (count) => (count > 1 ? `Searched ${count} times` : 'Searched once'),
  web: () => 'Browsed the web',
  skill: (count) => (count > 1 ? `Used ${count} skills` : 'Used a skill'),
  helper: (count) => (count > 1 ? `Used helpers ${count} times` : 'Used helpers'),
  memory: () => 'Used its memory',
  computer: () => 'Used its computer',
  other: (count) => (count > 1 ? `Used ${count} other tools` : 'Used another tool')
}

const readsAFile = new Set(['read_file', 'write_file', 'patch'])

function groupOf(tool: string): string {
  if (tool === 'skill_view' || tool === 'skills_list' || tool === 'skill_manage') return 'skill'
  const kind = category(tool)
  if (kind !== 'other') return kind
  const word = otherVerbs[tool]
  return word === 'helper' || word === 'memory' || word === 'computer' ? word : 'other'
}

/** The file's name from what the step worked on, which is its path. */
function fileOf({ tool }: ReplyStep): string | null {
  if (!tool || !readsAFile.has(tool.name)) return null
  return tool.context.split('\n')[0].split('/').at(-1)?.trim() || null
}

/** A finished reply's steps by kind, in the order each kind first came. Thinking isn't a step someone would look for. */
export function stepGroups(steps: readonly ReplyStep[]): StepGroup[] {
  const groups = new Map<string, ReplyStep[]>()
  for (const step of steps) {
    if (!step.tool) continue
    const id = groupOf(step.tool.name)
    groups.set(id, [...(groups.get(id) ?? []), step])
  }
  return [...groups].map(([id, of]) => {
    // One file read twice is one file.
    const files = new Set(of.map(fileOf))
    const count = (id === 'read' || id === 'edit') && !files.has(null) ? files.size : of.length
    return { id, words: groupWords[id](count, [...files][0]), failed: of.filter((step) => step.failed).length, steps: of }
  })
}

export function duration(seconds: number): string {
  const total = Math.round(seconds)
  return total < 60 ? `${total}s` : `${Math.floor(total / 60)}m ${total % 60}s`
}
