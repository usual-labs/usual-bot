/**
 * Port of UsualUI/Thread/TableTools.swift's `ReplyTable`, `TableActions` and `FullTable`: a reply's
 * table with what you can do to it: sort by a column, open it at full size, copy it as Markdown or
 * CSV. The tools sit in a row under it. Streamdown draws the cells; the sort reorders its rows.
 */
import { ArrowDownUp, ChevronDown, ChevronUp, Copy, Maximize2 } from 'lucide-react'
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { ScrollCueBox } from '@/components/ScrollCueBox'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { columnName, sortedOrder, tableCSV, tableMarkdown, tableModel, type TableModel, type TableSort, type TreeNode } from '@/features/thread/tableTools'

type Element = ReactElement<{ children?: ReactNode; node?: TreeNode }>

/** The table's children with its body's rows in `order`. */
function reordered(children: ReactNode, order: readonly number[]): ReactNode {
  return Children.map(children, (child) => {
    if (!isValidElement(child)) return child
    const element = child as Element
    if (element.props.node?.tagName !== 'tbody') return child
    const rows = Children.toArray(element.props.children).filter(isValidElement)
    if (rows.length !== order.length) return child
    return cloneElement(element, {}, order.map((index) => rows[index]))
  })
}

function TableView({ children, fullSize = false }: { children: ReactNode; fullSize?: boolean }) {
  return fullSize ? (
    <table>{children}</table>
  ) : (
    <ScrollCueBox axis="x" cueColor="var(--bubble)" className="thin-scroll max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Table">
      <table>{children}</table>
    </ScrollCueBox>
  )
}

export function ReplyTable({ children, node }: { children?: ReactNode; node?: unknown }) {
  const table = tableModel(node as TreeNode | undefined)
  const [sort, setSort] = useState<TableSort | null>(null)
  const [showsFull, setShowsFull] = useState(false)
  if (!table) return <TableView>{children}</TableView>
  const order = sortedOrder(table, sort)
  const rows = reordered(children, order)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <TableView>{rows}</TableView>
      <div className="flex items-center justify-end gap-1 text-secondary-ink">
        <TableActions table={table} sort={sort} setSort={setSort} order={order} />
        <button type="button" onClick={() => setShowsFull(true)} aria-label="Open Full Size" title="Open Full Size" className={toolButton}>
          <Maximize2 className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <Dialog open={showsFull} onOpenChange={setShowsFull}>
        <DialogContent className="flex max-h-[calc(100%-32px)] w-[min(1100px,calc(100%-32px))] max-w-none flex-col bg-floating shadow-float sm:max-w-none">
          <DialogHeader className="flex-row items-center gap-2 pr-8">
            <DialogTitle className="flex-1">Table</DialogTitle>
            <span className="flex items-center gap-1 text-secondary-ink">
              <TableActions table={table} sort={sort} setSort={setSort} order={order} />
            </span>
          </DialogHeader>
          {/* A wide table at full size: it scrolls both ways, every column at its own width. */}
          <div className="message-markdown message-text thin-scroll full-table min-h-0 overflow-auto text-ink" tabIndex={0} role="region" aria-label="Table">
            <TableView fullSize>{rows}</TableView>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const toolButton =
  'flex size-7 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-selection hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-selection'

/** Sort and Copy, as menus: under a reply's table and in the full-size one's bar. */
function TableActions({ table, sort, setSort, order }: { table: TableModel; sort: TableSort | null; setSort: (sort: TableSort | null) => void; order: readonly number[] }) {
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => toast('Copied the table'),
      () => toast('Couldn’t copy the table. Your browser didn’t allow it.')
    )
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger aria-label="Sort" title="Sort" className={toolButton}>
          <ArrowDownUp className="size-3.5" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="bg-floating shadow-float">
          {table.header.map((_, column) => {
            const current = sort?.column === column ? sort : null
            return (
              <DropdownMenuItem key={column} onSelect={() => setSort({ column, ascending: !(current?.ascending ?? false) })}>
                <span className="flex-1">{columnName(table, column)}</span>
                {current && (current.ascending ? <ChevronUp aria-label="Ascending" /> : <ChevronDown aria-label="Descending" />)}
              </DropdownMenuItem>
            )
          })}
          {sort && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setSort(null)}>Original Order</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger aria-label="Copy Table" title="Copy Table" className={toolButton}>
          <Copy className="size-3.5" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="bg-floating shadow-float">
          <DropdownMenuItem onSelect={() => copy(tableMarkdown(table, order))}>Copy as Markdown</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => copy(tableCSV(table, order))}>Copy as CSV</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
