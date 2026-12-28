// @vitest-environment jsdom
/**
 * The scrim fades for at least as long as what's over it. Gone first, it comes back above a dialog
 * reopened while still fading, and no click reaches the dialog.
 */
import './browser'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { AlertDialog, AlertDialogContent, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'

/** Tailwind's own is 150 ms. */
const leaving = (slot: string) => {
  const classes = document.querySelector(`[data-slot=${slot}]`)!.className
  return Number(/(?:^|\s)data-\[state=closed\]:duration-(\d+)/.exec(classes)?.[1] ?? /(?:^|\s)duration-(\d+)/.exec(classes)?.[1] ?? 150)
}

it.each<[string, ReactNode]>([
  ['dialog', <Dialog open><DialogContent aria-describedby={undefined}><DialogTitle>One</DialogTitle></DialogContent></Dialog>],
  ['dialog', <Dialog open><DialogContent fillsWindow aria-describedby={undefined}><DialogTitle>One</DialogTitle></DialogContent></Dialog>],
  ['alert-dialog', <AlertDialog open><AlertDialogContent aria-describedby={undefined}><AlertDialogTitle>One</AlertDialogTitle></AlertDialogContent></AlertDialog>],
  ['sheet', <Sheet open><SheetContent aria-describedby={undefined}><SheetTitle>One</SheetTitle></SheetContent></Sheet>]
])('a %s’s scrim leaves no sooner than it does', async (slot, dialog) => {
  document.body.innerHTML = '<div id="root"></div>'
  const root = createRoot(document.getElementById('root')!)
  await act(async () => root.render(dialog))
  expect(leaving(`${slot}-overlay`)).toBeGreaterThanOrEqual(leaving(`${slot}-content`))
  await act(async () => root.unmount())
})
