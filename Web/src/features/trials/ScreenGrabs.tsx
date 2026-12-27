/**
 * Port of UsualUI/QuickMessage/ScreenContextViews.swift and ScreenContext.swift, in the ⌥Space panel:
 * the button at the start of its box that adds the front window, an area or the selected text, what
 * was added above the box, and what's said about it. Nothing is taken until you pick one, and it's
 * held in memory only.
 */
import { AppWindowMac, Scan, SquareDashed, TextCursor, TextQuote, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { announce } from '@/components/announce'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { type Clip, clipSpoken, clipTitle, mostClips, mostClipText } from '@/features/trials/clips'
import { permissionWords } from '@/features/trials/permissionWords'
import { cn } from '@/lib/utils'
import { uuid } from '@/gateway/json'
import type { DesktopGrab, DesktopGrabKind, DesktopPermission, DesktopTrials } from '@shared/desktopTrials'

type Note = { kind: 'needs'; what: DesktopGrabKind; permission: DesktopPermission; asked: boolean } | { kind: 'grabbing' } | { kind: 'problem'; words: string } | null

export interface ScreenGrabs {
  clips: Clip[]
  note: Note
  add: (what: DesktopGrabKind) => Promise<void>
  /** After the panel said why: macOS asks, and it goes ahead if it's allowed. */
  allow: (need: Extract<Note, { kind: 'needs' }>) => Promise<void>
  dismiss: () => void
  remove: (ids: string[]) => void
}

export function useScreenGrabs(bridge: DesktopTrials, done: () => void): ScreenGrabs {
  const [clips, setClips] = useState<Clip[]>([])
  const [note, setNote] = useState<Note>(null)
  const count = clips.length
  const isBusy = note?.kind === 'grabbing'
  const add = useCallback(
    async (what: DesktopGrabKind) => {
      if (isBusy) return
      const tell = (next: Note) => {
        setNote(next)
        if (next?.kind === 'problem') announce(next.words)
        if (next?.kind === 'needs') announce(permissionWords(next.permission, next.asked))
      }
      if (count >= mostClips) return tell({ kind: 'problem', words: `Up to ${mostClips} per message. Remove one to add another.` })
      setNote({ kind: 'grabbing' })
      const grab = await bridge.grab(what)
      if (grab.kind === 'needs') return tell({ kind: 'needs', what, permission: grab.permission, asked: grab.asked })
      if (grab.kind === 'failed') return tell({ kind: 'problem', words: grabProblem(what, grab) })
      tell(null)
      if (grab.kind !== 'cancelled') {
        setClips((before) => [
          ...before,
          grab.kind === 'text' ? { id: uuid(), app: grab.app, kind: 'text', text: grab.text.slice(0, mostClipText) } : { id: uuid(), app: grab.app, kind: 'picture', data: new Blob([grab.png as BlobPart], { type: 'image/png' }) }
        ])
        announce('Added to your message')
        if (grab.kind === 'text' && grab.text.length > mostClipText) tell({ kind: 'problem', words: `Only the first ${mostClipText.toLocaleString()} characters were added.` })
      }
      done()
    },
    [bridge, count, isBusy, done]
  )
  const allow = useCallback(
    async (need: Extract<Note, { kind: 'needs' }>) => {
      const allowed = await bridge.allow(need.permission)
      if (!allowed) return setNote({ ...need, asked: true })
      await add(need.what)
    },
    [bridge, add]
  )
  const dismiss = useCallback(() => setNote((now) => (now?.kind === 'grabbing' ? now : null)), [])
  const remove = useCallback((ids: string[]) => setClips((now) => (now.some((clip) => ids.includes(clip.id)) ? now.filter((clip) => !ids.includes(clip.id)) : now)), [])
  return useMemo(() => ({ clips, note, add, allow, dismiss, remove }), [clips, note, add, allow, dismiss, remove])
}

export function grabProblem(what: DesktopGrabKind, { why, app }: Extract<DesktopGrab, { kind: 'failed' }>): string {
  if (why === 'noHelper') return 'Usual Bot can’t see other apps right now. Quit it and open it again.'
  if (what === 'area') return 'macOS didn’t give a picture of that area. Try again.'
  if (what === 'window') return why === 'gone' && app ? `${app}’s window closed or moved. Open the panel over it again.` : why === 'nothing' ? 'No window was in front when the panel opened.' : 'macOS didn’t give a picture of that window. Try again.'
  return app ? `Couldn’t read a selection in ${app}. Select some text there, or add a picture.` : 'No app was in front when the panel opened.'
}

/** Add the front window, an area, or the selected text. ⌥⌘1, 2 and 3 do the same. */
export function ScreenMenu({ screen, front }: { screen: ScreenGrabs; front: string | null }) {
  const item = (what: DesktopGrabKind, label: string, Icon: typeof Scan, key: string, off = false) => (
    <DropdownMenuItem disabled={off} onSelect={() => void screen.add(what)}>
      <Icon aria-hidden="true" />
      {label}
      <DropdownMenuShortcut>{key}</DropdownMenuShortcut>
    </DropdownMenuItem>
  )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="mb-0.5 rounded-full text-secondary-ink" disabled={screen.note?.kind === 'grabbing'} title="Add Screen" aria-label="Add what’s on screen">
          <Scan />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {item('window', front ? `${front} Window` : 'Front Window', AppWindowMac, '⌥⌘1', front === null)}
        {item('area', 'Pick an Area', SquareDashed, '⌥⌘2')}
        {item('text', 'Selected Text', TextCursor, '⌥⌘3', front === null)}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** What was added, above the box. Clicking one shows it here, with Remove. */
export function ScreenClips({ screen }: { screen: ScreenGrabs }) {
  const [shownId, setShownId] = useState<string | null>(null)
  if (screen.clips.length === 0) return null
  const shown = screen.clips.find((clip) => clip.id === shownId)
  return (
    <section aria-label="Added from the screen" className="flex flex-col gap-2.5 pt-3">
      <ul className="thin-scroll flex gap-2 overflow-x-auto px-[22px]">
        {screen.clips.map((clip) => (
          <li key={clip.id} className="shrink-0">
            <button
              type="button"
              aria-label={clipSpoken(clip)}
              aria-expanded={clip.id === shownId}
              onClick={() => setShownId(clip.id === shownId ? null : clip.id)}
              className={cn('flex h-9 cursor-pointer items-center gap-2 rounded-[10px] border-[1.5px] border-transparent bg-selection pr-2.5 pl-1.5 text-[12.5px] text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', clip.id === shownId && 'border-ink')}
            >
              {clip.kind === 'picture' ? <Picture clip={clip} className="h-7 w-9 rounded-[5px] object-cover" /> : <TextQuote aria-hidden="true" className="size-3.5 shrink-0 text-secondary-ink" />}
              <span className="max-w-[180px] truncate">{clipTitle(clip)}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown && (
        <div className="mx-4 flex flex-col gap-2.5 rounded-xl bg-selection/60 p-3">
          {shown.kind === 'picture' ? <Picture clip={shown} className="mx-auto max-h-[220px] max-w-full rounded-lg object-contain" /> : <p className="thin-scroll max-h-40 overflow-y-auto text-[13px] whitespace-pre-wrap text-ink select-text">{shown.text}</p>}
          <div className="flex items-center gap-2.5">
            <p className="min-w-0 flex-1 text-[12px] text-secondary-ink">Sent only with your message, to your gateway.</p>
            <Button variant="outline" size="xs" className="text-danger" onClick={() => (setShownId(null), screen.remove([shown.id]))}>
              Remove
            </Button>
            <Button variant="outline" size="xs" onClick={() => setShownId(null)}>
              Done
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

function Picture({ clip, className }: { clip: Extract<Clip, { kind: 'picture' }>; className: string }) {
  const [url, setURL] = useState<string | null>(null)
  useEffect(() => {
    const made = URL.createObjectURL(clip.data)
    setURL(made)
    return () => URL.revokeObjectURL(made)
  }, [clip.data])
  return url ? <img src={url} alt="" className={className} /> : <span className={cn('bg-selection', className)} />
}

/** Under the box: why macOS is about to ask, how to turn a permission on, or what went wrong. Each has a way out. */
export function ScreenNote({ screen }: { screen: ScreenGrabs }) {
  const { note } = screen
  if (!note) return null
  return (
    <div role="status" className="flex items-center gap-2.5 px-[26px] pb-3 text-[12.5px] text-secondary-ink">
      <p className="min-w-0 flex-1">{note.kind === 'grabbing' ? 'Adding from the screen…' : note.kind === 'problem' ? note.words : permissionWords(note.permission, note.asked)}</p>
      {note.kind === 'needs' && !note.asked && (
        <>
          <Button variant="ghost" size="xs" onClick={screen.dismiss}>
            Not Now
          </Button>
          <Button variant="outline" size="xs" onClick={() => void screen.allow(note)}>
            Continue
          </Button>
        </>
      )}
      {note.kind === 'needs' && note.asked && (
        <Button variant="outline" size="xs" onClick={() => void screen.allow(note)}>
          Open System Settings
        </Button>
      )}
      {note.kind !== 'grabbing' && !(note.kind === 'needs' && !note.asked) && <IconButton label="Dismiss" icon={X} look="plain" size={24} onClick={screen.dismiss} />}
    </div>
  )
}
