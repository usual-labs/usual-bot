/**
 * An artifact: a page a Bot made, with a small database of its own. Both are in the Bot's folder on the
 * gateway, where the `usual-bot` plugin keeps them (`Integrations/usual-bot/artifacts.py`). This is what its
 * list says of each, read the way the rest of the gateway's JSON is.
 */
import { field, nonBlank, num, rows, str } from '@/gateway/json'

export const artifactIcons = ['page', 'board', 'chart', 'table', 'list', 'calendar', 'form', 'map'] as const
export type ArtifactIcon = (typeof artifactIcons)[number]

/** A site outside the code libraries that the page asked to load from, and what you said. */
export interface ArtifactSite {
  host: string
  /** The Bot's words for what it's for: "the forecast". */
  why: string
  state: 'asked' | 'allowed' | 'refused'
}

/** One time a routine changed it. */
export interface ArtifactRun {
  /** ms. */
  at: number
  /** The routine's name. */
  name: string
}

export interface Artifact {
  id: string
  name: string
  icon: ArtifactIcon
  /** ms. */
  madeAt: number
  updatedAt: number
  /** Who changed it last; `null` when that isn't known, as after the Bot's own shell wrote to it. */
  by: { who: 'bot' | 'you' } | { who: 'routine'; name: string } | null
  /** Goes up when the page is written again, and what the data is at. */
  pageRevision: number
  dataRevision: string
  /** The version of `window.artifact` its page was written for (`artifactVersion`). */
  needs: number
  isPinned: boolean
  /** The Bot hears about your changes (Settings › Labs). */
  wakesBot: boolean
  sites: ArtifactSite[]
  /** The newest times a routine changed it, oldest first. */
  runs: ArtifactRun[]
}

/** A script of a page's that nothing caught. */
export interface PageFailure {
  message: string
  /** 0 when that isn't known. */
  line: number
  /** Nothing of the page shows. */
  isBlank: boolean
}

const idPattern = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/

/** Whether the plugin takes this as an artifact's ID. */
export function isArtifactId(id: string): boolean {
  return idPattern.test(id)
}

/** What an artifact is called until the gateway says: `launch-board` is "Launch board". */
export function nameFromId(id: string): string {
  const words = id.split('-').filter(Boolean).join(' ')
  return words === '' ? 'Artifact' : words[0].toUpperCase() + words.slice(1)
}

export function parseIcon(value: unknown): ArtifactIcon | null {
  return artifactIcons.find((icon) => icon === value) ?? null
}

function parseAuthor(value: unknown): Artifact['by'] {
  const who = str(field(value, 'who'))
  if (who === 'routine') return { who, name: nonBlank(str(field(value, 'name'))) ?? 'A routine' }
  return who === 'bot' || who === 'you' ? { who } : null
}

function parseSite(value: unknown): ArtifactSite | null {
  const host = str(field(value, 'host'))
  const state = str(field(value, 'state'))
  if (!host) return null
  return { host, why: str(field(value, 'why')) ?? '', state: state === 'allowed' || state === 'refused' ? state : 'asked' }
}

export function parseArtifact(value: unknown): Artifact | null {
  const id = str(field(value, 'id'))
  if (id === undefined || !isArtifactId(id)) return null
  const updated = num(field(value, 'updated_at')) ?? 0
  return {
    id,
    name: nonBlank(str(field(value, 'name'))) ?? nameFromId(id),
    icon: parseIcon(field(value, 'icon')) ?? 'page',
    madeAt: (num(field(value, 'made_at')) ?? updated) * 1000,
    updatedAt: updated * 1000,
    by: parseAuthor(field(value, 'by')),
    pageRevision: num(field(value, 'page_revision')) ?? 0,
    dataRevision: str(field(value, 'data_revision')) ?? '',
    needs: num(field(value, 'needs')) ?? 1,
    isPinned: field(value, 'pinned') === true,
    wakesBot: field(value, 'wake') === true,
    sites: rows(field(value, 'sites')).flatMap((site) => parseSite(site) ?? []),
    runs: rows(field(value, 'runs')).flatMap((run) => {
      const at = num(field(run, 'at'))
      return at === undefined ? [] : [{ at: at * 1000, name: nonBlank(str(field(run, 'name'))) ?? 'A routine' }]
    })
  }
}

/** Pinned ones first, then the newest change. */
export function inOrder(artifacts: readonly Artifact[]): Artifact[] {
  return [...artifacts].sort((left, right) => Number(right.isPinned) - Number(left.isPinned) || right.updatedAt - left.updatedAt)
}
