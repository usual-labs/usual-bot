/**
 * Port of UsualUI/Thread/JSONTree.swift's `JSONNode`: JSON as a tree, keys in the order written.
 * `JSON.parse` loses it (integer-like keys move first, a key written twice keeps one), and a reply's
 * JSON reads in the order the Bot wrote it.
 */

export type JSONNode =
  | { kind: 'object'; pairs: { key: string; value: JSONNode }[] }
  | { kind: 'array'; items: JSONNode[] }
  | { kind: 'string'; value: string }
  /** As written, so `1.50` stays `1.50`. */
  | { kind: 'number'; text: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'null' }

/** Bigger than this, a block stays code: a tree of it would be slower to draw than to read. */
export const jsonSizeLimit = 200_000

/** The languages a code block is JSON in. */
export function isJSONLanguage(language: string | null): boolean {
  return ['json', 'jsonc', 'json5', 'geojson'].includes(language?.toLowerCase() ?? '')
}

// A code block's view is made again on every change to its chat.
const parsed = new Map<string, JSONNode | null>()

/** `parseJSONTree`, remembered for the most recent blocks. */
export function jsonTree(text: string): JSONNode | null {
  if (parsed.has(text)) return parsed.get(text) ?? null
  const tree = parseJSONTree(text)
  if (parsed.size >= 50) parsed.delete(parsed.keys().next().value!)
  parsed.set(text, tree)
  return tree
}

/** `text` as a tree; `null` unless it's one whole JSON value. */
export function parseJSONTree(text: string): JSONNode | null {
  if (new TextEncoder().encode(text).length > jsonSizeLimit) return null
  const reader = new Reader(text)
  const node = reader.value(0)
  if (node === null) return null
  reader.skipSpace()
  return reader.atEnd ? node : null
}

export function isContainer(node: JSONNode): boolean {
  return node.kind === 'object' || node.kind === 'array'
}

/** The node's children, keyed by name or index. */
export function children(node: JSONNode): { label: string; node: JSONNode }[] {
  if (node.kind === 'object') return node.pairs.map((pair) => ({ label: pair.key, node: pair.value }))
  if (node.kind === 'array') return node.items.map((item, index) => ({ label: String(index), node: item }))
  return []
}

/** What an open container's row shows: its opening bracket, its contents under it. */
export function opener(node: JSONNode): string {
  if (node.kind === 'object') return '{'
  if (node.kind === 'array') return '['
  return summary(node)
}

/** What a row shows after its key: a value, or what a closed container holds. */
export function summary(node: JSONNode): string {
  switch (node.kind) {
    case 'object':
      return node.pairs.length === 1 ? '{1 key}' : `{${node.pairs.length} keys}`
    case 'array':
      return node.items.length === 1 ? '[1 item]' : `[${node.items.length} items]`
    case 'string':
      return `"${node.value}"`
    case 'number':
      return node.text
    case 'bool':
      return node.value ? 'true' : 'false'
    case 'null':
      return 'null'
  }
}

/** The paths open at first: the top two levels. A path is the row's index path, which keys can't make collide. */
export function initiallyOpen(root: JSONNode): Set<string> {
  const open = new Set(['$'])
  children(root).forEach((child, index) => {
    if (isContainer(child.node)) open.add(`$/${index}`)
  })
  return open
}

export interface JSONRow {
  id: string
  label: string | null
  node: JSONNode
  depth: number
}

/** The rows showing: each open container's children under it. */
export function jsonRows(root: JSONNode, open: ReadonlySet<string>): JSONRow[] {
  const rows: JSONRow[] = []
  const add = (label: string | null, node: JSONNode, path: string, depth: number) => {
    rows.push({ id: path, label, node, depth })
    if (!open.has(path)) return
    children(node).forEach((child, index) => add(child.label, child.node, `${path}/${index}`, depth + 1))
  }
  add(null, root, '$', 0)
  return rows
}

class Reader {
  private at = 0

  constructor(private readonly text: string) {}

  get atEnd(): boolean {
    return this.at >= this.text.length
  }

  skipSpace() {
    while (this.at < this.text.length && ' \t\n\r'.includes(this.text[this.at])) this.at += 1
  }

  value(depth: number): JSONNode | null {
    if (depth >= 64) return null
    this.skipSpace()
    if (this.atEnd) return null
    const character = this.text[this.at]
    if (character === '{') return this.object(depth)
    if (character === '[') return this.array(depth)
    if (character === '"') {
      const value = this.string()
      return value === null ? null : { kind: 'string', value }
    }
    if (character === 't') return this.word('true', { kind: 'bool', value: true })
    if (character === 'f') return this.word('false', { kind: 'bool', value: false })
    if (character === 'n') return this.word('null', { kind: 'null' })
    return this.number()
  }

  private object(depth: number): JSONNode | null {
    this.at += 1
    const pairs: { key: string; value: JSONNode }[] = []
    this.skipSpace()
    if (this.text[this.at] === '}') {
      this.at += 1
      return { kind: 'object', pairs }
    }
    for (;;) {
      this.skipSpace()
      const key = this.string()
      if (key === null) return null
      this.skipSpace()
      if (this.text[this.at] !== ':') return null
      this.at += 1
      const value = this.value(depth + 1)
      if (value === null) return null
      pairs.push({ key, value })
      this.skipSpace()
      const next = this.text[this.at]
      this.at += 1
      if (next === '}') return { kind: 'object', pairs }
      if (next !== ',') return null
    }
  }

  private array(depth: number): JSONNode | null {
    this.at += 1
    const items: JSONNode[] = []
    this.skipSpace()
    if (this.text[this.at] === ']') {
      this.at += 1
      return { kind: 'array', items }
    }
    for (;;) {
      const item = this.value(depth + 1)
      if (item === null) return null
      items.push(item)
      this.skipSpace()
      const next = this.text[this.at]
      this.at += 1
      if (next === ']') return { kind: 'array', items }
      if (next !== ',') return null
    }
  }

  private word(word: string, node: JSONNode): JSONNode | null {
    if (!this.text.startsWith(word, this.at)) return null
    this.at += word.length
    return node
  }

  private number(): JSONNode | null {
    const start = this.at
    while (this.at < this.text.length && '+-0123456789.eE'.includes(this.text[this.at])) this.at += 1
    const text = this.text.slice(start, this.at)
    // JSON's own grammar, which `Number` is looser than ("1.", "+1", ".5").
    if (!/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(text)) return null
    return { kind: 'number', text }
  }

  /** A string, its escapes decoded by `JSON.parse`, which knows them all. */
  string(): string | null {
    if (this.text[this.at] !== '"') return null
    const start = this.at
    this.at += 1
    while (this.at < this.text.length && this.text[this.at] !== '"') this.at += this.text[this.at] === '\\' ? 2 : 1
    if (this.atEnd) return null
    this.at += 1
    try {
      const value: unknown = JSON.parse(this.text.slice(start, this.at))
      return typeof value === 'string' ? value : null
    } catch {
      return null
    }
  }
}
