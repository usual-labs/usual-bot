/** Marks words in a reply's Markdown once it's parsed, for the steps that make links and dates of them. Code, links and maths are left alone. */
export interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

const leftAlone = new Set(['a', 'code', 'pre', 'script', 'style', 'svg', 'math', 'data', 'button'])

function isLeftAlone(node: HastNode): boolean {
  if (node.tagName && leftAlone.has(node.tagName)) return true
  const className = node.properties?.className
  const names = Array.isArray(className) ? className.map(String) : typeof className === 'string' ? className.split(' ') : []
  return names.some((name) => name.startsWith('katex') || name.startsWith('math'))
}

/** Puts what `mark` makes of each run of words in its place; `null` leaves it. */
export function markText(node: HastNode, mark: (text: string) => HastNode[] | null) {
  if (!node.children) return
  const children: HastNode[] = []
  for (const child of node.children) {
    if (child.type === 'text' && child.value) {
      children.push(...(mark(child.value) ?? [child]))
      continue
    }
    if (child.type === 'element' && !isLeftAlone(child)) markText(child, mark)
    children.push(child)
  }
  node.children = children
}
