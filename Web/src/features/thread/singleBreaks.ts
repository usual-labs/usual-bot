/**
 * A rehype step: a reply's line break shows as one line break. Markdown's hard break (which
 * `keepingLineBreaks` makes of each single one) becomes `<br>` and then a newline, and a message's
 * paragraphs keep newlines (`white-space: pre-wrap` in thread.css, for its spaces), so each line
 * stood a blank line apart from the next, as a paragraph would. The Mac draws one break.
 */
interface Node {
  type: string
  tagName?: string
  value?: string
  children?: Node[]
}

function drop(node: Node) {
  const children = node.children
  if (!children) return
  children.forEach((child, index) => {
    const next = children[index + 1]
    if (child.type === 'element' && child.tagName === 'br' && next?.type === 'text' && next.value?.startsWith('\n')) next.value = next.value.slice(1)
    drop(child)
  })
  node.children = children.filter((child) => child.type !== 'text' || child.value !== '')
}

export function rehypeSingleBreaks() {
  return (tree: Node) => drop(tree)
}
