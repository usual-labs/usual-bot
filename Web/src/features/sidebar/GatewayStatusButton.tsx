/**
 * Port of UsualUI/Settings/GatewayStatusButton.swift (`NewsDot`, `SignOutNote`,
 * `signOutConfirmation`): a gateway's name and dot, and signing out of it. The button itself is in
 * SidebarFooter.tsx.
 */
import type { GatewaySummary } from '@shared/api'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { displayAddress } from '@/gateway/errors'
import type { LinkState } from '@/gateway/linkStatus'
import type { AppModel } from '@/model/AppModel'
import { thisDevice } from '@/lib/desktop'

export function gatewayName(gateway: Pick<GatewaySummary, 'name' | 'address'>): string {
  return gateway.name || displayAddress(gateway.address)
}

/** Green online, amber connecting, red offline. */
export function linkDotClass(state: LinkState): string {
  return state.kind === 'online' ? 'bg-online' : state.kind === 'connecting' ? 'bg-needs-you-ink' : 'bg-danger'
}

/** Another gateway has notifications waiting. */
export function NewsDot() {
  return <span aria-hidden="true" className="inline-block size-[7px] shrink-0 rounded-full bg-primary" />
}

/** What signing out does, under the button and in its confirmation. On the web it's the whole deployment's. */
export const signOutNote = thisDevice
  ? `Signing out removes this gateway’s sign-in, and its cached chats and drafts, from ${thisDevice}.`
  : 'Signing out removes this gateway’s sign-in from the Usual Bot server, for every browser that uses it, and its cached chats and drafts from this browser.'

/** Asks before signing out: it can't be undone, and the chats come back only from the gateway. */
export function SignOutDialog({ app, gatewayId, name, open, onOpenChange }: { app: AppModel; gatewayId: string; name: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="bg-floating shadow-float">
        <AlertDialogHeader>
          <AlertDialogTitle>Sign out of {name}?</AlertDialogTitle>
          <AlertDialogDescription>{signOutNote}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-on-color hover:bg-destructive/90" onClick={() => void app.signOut(gatewayId)}>
            Sign Out
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
