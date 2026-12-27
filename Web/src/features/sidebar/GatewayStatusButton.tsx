/**
 * Port of UsualUI/Settings/GatewayStatusButton.swift (`GatewayStatusButton`, `GatewayChoices`,
 * `NewsDot`, `SignOutNote`, `signOutConfirmation`).
 *
 * Which gateway, whether it's reachable, switching to the other one, naming it and signing out: the
 * sidebar's footer on a wide page. The phone has the same in Settings, behind the gear.
 */
import type { GatewaySummary } from '@shared/api'
import { Check, LogOut, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { displayAddress } from '@/gateway/errors'
import { type LinkState, linkStatusText } from '@/gateway/linkStatus'
import { useShellNavigation } from '@/features/shell/navigation'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { cn } from '@/lib/utils'
import { isDesktop, thisDevice } from '@/lib/desktop'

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

export function GatewayStatusButton({ app, gateway }: { app: AppModel; gateway: GatewayModel }) {
  const navigation = useShellNavigation()
  const [renaming, setRenaming] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const state = gateway.linkState
  const name = gatewayName(app.activeGateway ?? gateway.summary)
  const hasNews = app.gatewaysWithNews.size > 0
  const label = state.kind === 'online' ? name : state.kind === 'connecting' ? 'Connecting…' : 'Offline, retrying…'
  const status = linkStatusText(state)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Gateway ${name}, ${status}`}
            aria-description={hasNews ? 'New notifications on your other gateway' : undefined}
            title={`${name}: ${status}`}
            className="@container flex h-9 min-w-0 flex-1 cursor-pointer rounded-full bg-floating px-3.5 text-[12.5px] text-secondary-ink shadow-float outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {/* With Library, Plugins and Routines beside it, a narrow list leaves no room for words: the dot stands alone rather than "W…". */}
            <span className="flex h-full w-full min-w-0 items-center gap-2 @max-[6rem]:justify-center">
              <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', linkDotClass(state))} />
              <span className="truncate @max-[6rem]:hidden">{label}</span>
              {hasNews && <NewsDot />}
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-64 bg-floating shadow-float">
          <DropdownMenuLabel className="flex flex-col gap-0.5">
            <span className="truncate">{name}</span>
            <span className="text-[12px] font-normal whitespace-normal text-secondary-ink">{status}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <GatewayChoices app={app} onPick={(id) => navigation.openGateway(id)} />
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setRenaming(true)}>
            <Pencil aria-hidden="true" />
            Rename Gateway…
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setSigningOut(true)}>
            <LogOut aria-hidden="true" />
            Sign Out…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RenameGatewayDialog app={app} gatewayId={gateway.id} open={renaming} onOpenChange={setRenaming} />
      <SignOutDialog app={app} gatewayId={gateway.id} name={name} open={signingOut} onOpenChange={setSigningOut} />
    </>
  )
}

/** Each gateway, a check on the one in use: choosing another switches to it. Then Add Gateway, until there are as many as the app takes. */
export function GatewayChoices({ app, onPick }: { app: AppModel; onPick: (gatewayId: string) => void }) {
  const activeId = app.active?.id
  return (
    <>
      <DropdownMenuLabel className="text-[12px] font-normal text-secondary-ink">Gateways</DropdownMenuLabel>
      {app.gateways.map((summary) => (
        <DropdownMenuItem
          key={summary.id}
          onSelect={() => (summary.signedIn ? onPick(summary.id) : app.addGateway())}
          disabled={!summary.signedIn && !app.canAddGateway}
        >
          {summary.id === activeId ? <Check aria-hidden="true" /> : <span className="size-4" aria-hidden="true" />}
          <span className="flex min-w-0 flex-col">
            <span className="truncate">{gatewayName(summary)}</span>
            {!summary.signedIn ? (
              <span className="text-[12px] text-secondary-ink">Signed out. Choose it to sign in again.</span>
            ) : app.gatewaysWithNews.has(summary.id) ? (
              <span className="text-[12px] text-secondary-ink">New notifications</span>
            ) : null}
          </span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuItem disabled={!app.canAddGateway} onSelect={() => app.addGateway()}>
        <Plus aria-hidden="true" />
        Add Gateway…
      </DropdownMenuItem>
      {!app.canAddGateway && !app.isDemo && app.signedIn.length >= 2 && (
        <DropdownMenuLabel className="text-[12px] font-normal whitespace-normal text-secondary-ink">Two gateways at most. Sign out of one first.</DropdownMenuLabel>
      )}
      {app.isDemo && <DropdownMenuLabel className="text-[12px] font-normal whitespace-normal text-secondary-ink">The demo’s gateways are made up.</DropdownMenuLabel>}
    </>
  )
}

/** A name of your own for a gateway, kept on the server with it. Empty goes back to its address. */
export function RenameGatewayDialog({ app, gatewayId, open, onOpenChange }: { app: AppModel; gatewayId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const summary = app.gateways.find((gateway) => gateway.id === gatewayId)
  const [name, setName] = useState('')
  const host = summary ? displayAddress(summary.address) : ''
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setName(summary?.name ?? '')
        onOpenChange(next)
      }}
    >
      <DialogContent className="bg-floating shadow-float sm:max-w-sm" onOpenAutoFocus={() => setName(summary?.name ?? '')}>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            // Our server keeps the old name for an empty one, so empty sends the address's.
            void app.rename(gatewayId, name.trim() || new URL(summary?.address ?? 'http://localhost').hostname)
            onOpenChange(false)
          }}
        >
          <DialogHeader>
            <DialogTitle>Rename Gateway</DialogTitle>
            <DialogDescription>{isDesktop ? '' : 'Every browser that uses this Usual Bot server sees the name. '}Leave it empty to use the address.</DialogDescription>
          </DialogHeader>
          <Input aria-label="Gateway name" autoFocus placeholder={host} value={name} onChange={(event) => setName(event.target.value)} />
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">Rename</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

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
