/**
 * A reply's table on a card of its own, with Copy Table and Expand at its top right. A click on a column's
 * name sorts by it. Streamdown draws the cells; the sort reorders its rows. Expanded it's TableViewer.tsx.
 */
import { ArrowDown, ArrowUp, Check, Copy, Maximize2 } from 'lucide-react'
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode, useContext, useEffect, useState } from 'react'
import { announce } from '@/components/announce'
import { ContextMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { useShell } from '@/features/shell/ShellContext'
import { MessageMenuContext } from '@/features/thread/messageActions'
import { InBubbles } from '@/features/thread/replyBubbles'
import { TableViewer } from '@/features/thread/TableViewer'
import { columnName, nextSort, sortedOrder, tableCSV, tableHTML, tableMarkdown, tableModel, type TableModel, type TableSort, type TreeNode } from '@/features/thread/tableTools'
import { cn } from '@/lib/utils'

type Element = ReactElement<{ children?: ReactNode; node?: TreeNode }>

const elementsIn = (children: ReactNode) => Children.toArray(children).filter(isValidElement) as Element[]

/** Streamdown's rows in `order`, with each column's name a button that sorts by it. */
function sortable(children: ReactNode, table: TableModel, order: readonly number[], sort: TableSort | null, onSort: (column: number) => void): ReactNode {
  return Children.map(children, (child) => {
    if (!isValidElement(child)) return child
    const part = child as Element
    if (part.props.node?.tagName === 'tbody') {
      const rows = elementsIn(part.props.children)
      return rows.length === order.length ? cloneElement(part, {}, order.map((index) => rows[index])) : child
    }
    if (part.props.node?.tagName !== 'thead') return child
    return cloneElement(
      part,
      {},
      elementsIn(part.props.children).map((row) =>
        cloneElement(
          row,
          {},
          elementsIn(row.props.children).map((cell, column) => (
            <SortedHeader key={column} cell={cell} name={columnName(table, column)} isTrailing={table.alignments[column] === 'trailing'} sort={sort?.column === column ? sort : null} onSort={() => onSort(column)} />
          ))
        )
      )
    )
  })
}

function SortedHeader({ cell, name, isTrailing, sort, onSort }: { cell: Element; name: string; isTrailing: boolean; sort: TableSort | null; onSort: () => void }) {
  const Arrow = sort?.ascending === false ? ArrowDown : ArrowUp
  // The arrow goes before a right-aligned name, which then ends where its numbers do.
  return cloneElement(
    cell,
    { 'aria-sort': sort ? (sort.ascending ? 'ascending' : 'descending') : undefined } as object,
    <button type="button" aria-label={name} aria-description="Sorts the table by this column" onClick={onSort} className={cn('group/sort inline-flex items-center gap-1 rounded-sm text-inherit outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', isTrailing && 'flex-row-reverse')}>
      {cell.props.children}
      <Arrow className={cn('size-[0.8em] shrink-0 text-secondary-ink opacity-0 transition-opacity', sort ? 'opacity-100' : 'group-hover/sort:opacity-50')} strokeWidth={2.5} aria-hidden="true" />
    </button>
  )
}

/** What a table's card and its expanded view share: its sort, and copying it as shown. */
export interface ShownTable {
  rows: ReactNode
  copied: boolean
  copy: () => void
  /** Copy Table, Copy as CSV and Copy as Markdown. */
  copyEntries: MenuEntry[]
}

/** In every form at once: a spreadsheet or Notes takes the HTML, a plain text field the Markdown. */
async function copyTable(html: string, markdown: string): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return navigator.clipboard?.writeText(markdown)
  await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([markdown], { type: 'text/plain' }) })])
}

export function ReplyTable({ children, node }: { children?: ReactNode; node?: unknown }) {
  const table = tableModel(node as TreeNode | undefined)
  const { isPhone } = useShell()
  const inBubbles = useContext(InBubbles)
  // On a phone without bubbles it has the page's width, and needs no card.
  const isCard = inBubbles || !isPhone
  const messageMenu = useContext(MessageMenuContext)
  const [sort, setSort] = useState<TableSort | null>(null)
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  if (!table) return <Scrolling>{children}</Scrolling>
  const order = sortedOrder(table, sort)
  const copyText = (text: string) => void navigator.clipboard?.writeText(text).then(() => announce('Copied'))
  const copy = () => {
    void copyTable(tableHTML(table, order), tableMarkdown(table, order)).then(
      () => {
        setCopied(true)
        announce('Copied')
      },
      () => announce('Couldn’t copy the table.')
    )
  }
  const shown: ShownTable = {
    rows: sortable(children, table, order, sort, (column) => setSort((current) => nextSort(current, column))),
    copied,
    copy,
    copyEntries: [
      { kind: 'item', label: 'Copy Table', icon: Copy, onSelect: copy },
      { kind: 'item', label: 'Copy as CSV', onSelect: () => copyText(tableCSV(table, order)) },
      { kind: 'item', label: 'Copy as Markdown', onSelect: () => copyText(tableMarkdown(table, order)) }
    ]
  }
  const card = (
    <div
      role="group"
      aria-label="Table"
      className={cn('relative min-w-0', isCard ? 'rounded-bubble pt-7 pb-3.5 first:mt-0 last:mb-0' : 'pt-8', isCard && (inBubbles ? 'my-[12px]' : 'my-4'), isCard && (inBubbles ? 'bg-bubble' : 'border border-border'))}
    >
      <div className={cn('absolute top-0 flex text-secondary-ink', isCard ? 'right-1.5' : '-right-1.5', isPhone && 'gap-2')}>
        <CardButton label={copied ? 'Copied' : 'Copy Table'} icon={copied ? Check : Copy} onClick={copy} />
        <CardButton label="Expand" icon={Maximize2} onClick={() => setExpanded(true)} />
      </div>
      <Scrolling inset={isCard}>{shown.rows}</Scrolling>
      {expanded && <TableViewer table={shown} close={() => setExpanded(false)} />}
    </div>
  )
  // A phone's touch and hold is the message's own menu.
  if (isPhone) return card
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{card}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-52">
        <ContextMenuEntries entries={[...shown.copyEntries, separator, { kind: 'item', label: 'Expand', icon: Maximize2, onSelect: () => setExpanded(true) }, separator, ...(messageMenu?.() ?? [])]} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** As wide as it's given; a wider table scrolls sideways as one piece. */
function Scrolling({ inset = false, children }: { inset?: boolean; children: ReactNode }) {
  return (
    <div className={cn('thin-scroll max-w-full overflow-x-auto', inset && 'px-3.5')} tabIndex={0} role="region" aria-label="Table">
      <table>{children}</table>
    </div>
  )
}

function CardButton({ label, icon: Icon, onClick }: { label: string; icon: typeof Copy; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="flex size-7 items-center justify-center rounded-md outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
      <Icon className="size-3.5 phone:size-4" aria-hidden="true" />
    </button>
  )
}

