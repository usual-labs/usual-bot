/** Port of UsualUI/Thread/ActivitySummary.swift. */
import type { LucideIcon } from 'lucide-react'
import { CircleX, FileText, Globe, Pencil, Search, SquareTerminal, Wrench } from 'lucide-react'
import type { ToolStep } from '@/model/chat/transcriptItem'

/** Words for a run of tool calls: "Hermes read 2 files, edited 1 and ran 3 commands · 48s". */
export type Category = 'read' | 'edit' | 'run' | 'search' | 'web' | 'other'
const categories: Category[] = ['read', 'edit', 'run', 'search', 'web', 'other']

export function category(tool: string): Category {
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
  image_generate: 'image'
}

/** A short verb for one step in the expanded list. */
export function verb(tool: string): string {
  const kind = category(tool)
  return kind === 'other' ? (otherVerbs[tool] ?? tool.replaceAll('_', ' ')) : kind
}

/** The icon before a run of steps: what kind of work it was, or that some of it failed. */
export function symbol(steps: readonly ToolStep[]): LucideIcon {
  if (steps.some((step) => step.state === 'failed')) return CircleX
  const kinds = new Set(steps.map((step) => category(step.name)))
  if (kinds.size !== 1) return Wrench
  const icons: Record<Category, LucideIcon> = { read: FileText, edit: Pencil, run: SquareTerminal, search: Search, web: Globe, other: Wrench }
  return icons[[...kinds][0]]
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

/** What the Bot is doing right now, while a step runs. */
export function current(steps: readonly ToolStep[]): string | null {
  const step = steps.findLast((item) => item.state === 'running')
  if (!step) return null
  return [doing(step.name), step.progress].filter(Boolean).join(' · ')
}

export function activityLine(steps: readonly ToolStep[], agent: string): string {
  const counts = new Map<Category, number>()
  for (const step of steps) counts.set(category(step.name), (counts.get(category(step.name)) ?? 0) + 1)
  const pieces = categories.flatMap((kind) => {
    const count = counts.get(kind)
    return count === undefined ? [] : [phrase(kind, count, counts.size > 1)]
  })
  let line = `${agent} ${joined(pieces)}`
  const seconds = steps.reduce((total, step) => total + (step.duration ?? 0), 0)
  if (seconds >= 1) line += ' · ' + duration(seconds)
  const failed = steps.filter((step) => step.state === 'failed').length
  if (failed > 0) line += ` · ${failed} failed`
  return line
}

/** The line stays generic, "edited a file" rather than a path or a command line: the expanded steps show what each one worked on. */
function phrase(kind: Category, count: number, mixed: boolean): string {
  switch (kind) {
    case 'read':
      return count === 1 ? 'read a file' : `read ${count} files`
    case 'edit':
      return count === 1 ? 'edited a file' : `edited ${count} files`
    case 'run':
      return count === 1 ? 'ran a command' : `ran ${count} commands`
    case 'search':
      return count === 1 ? 'searched once' : `searched ${count} times`
    case 'web':
      return 'browsed the web'
    case 'other':
      if (count === 1) return mixed ? 'used another tool' : 'used a tool'
      return mixed ? `used ${count} other tools` : `used ${count} tools`
  }
}

function joined(pieces: string[]): string {
  if (pieces.length <= 1) return pieces[0] ?? ''
  return pieces.slice(0, -1).join(', ') + ' and ' + pieces[pieces.length - 1]
}

export function duration(seconds: number): string {
  const total = Math.round(seconds)
  return total < 60 ? `${total}s` : `${Math.floor(total / 60)}m ${total % 60}s`
}
