/**
 * Port of UsualUI/Connect/YoureInSheet.swift: once per gateway, after its first sign-in in this
 * browser, its Bots, the Simple or Advanced view until you've picked one, and up to three things
 * worth doing, the same rows as Settings › Gateway. Start Chatting closes it; Settings keeps the
 * choice and the list.
 */
import { useEffect, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { chatPreferences, useChatPreferences } from '@/features/settings/chatPreferences'
import { PlainSection } from '@/features/settings/gateway/PlainSection'
import { Spinner, WorthDoingRow } from '@/features/settings/gateway/WorthDoingRow'
import { SettingsNote, SettingsSection } from '@/features/settings/parts'
import { ViewChoice } from '@/features/settings/ViewChoice'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { firstRun } from '@/model/firstRun'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'

export function YoureInHost() {
  const app = useApp()
  const run = useModel(firstRun(app))
  const gateway = useActiveGateway()
  const open = run.youreIn !== null && gateway?.id === run.youreIn && !app.showsConnect
  return (
    <Dialog open={open} onOpenChange={(next) => !next && run.closeYoureIn()}>
      <DialogContent className="max-h-[min(720px,calc(100%-32px))] overflow-y-auto bg-window shadow-float sm:max-w-md">
        {open && gateway && <YoureIn gateway={gateway} close={() => run.closeYoureIn()} />}
      </DialogContent>
    </Dialog>
  )
}

function YoureIn({ gateway, close }: { gateway: GatewayModel; close: () => void }) {
  const app = useApp()
  const checkup = useModel(gatewayCheckup(gateway))
  useChatPreferences()
  // Nobody has picked a view in this browser yet. Read once, so picking doesn't hide the rows.
  const [asksView] = useState(() => !chatPreferences.viewChosen)
  const online = checkup.isOnline
  useEffect(() => {
    if (online && !checkup.hasChecked) void checkup.refresh()
  }, [checkup, online])
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent')
  const summary = app.activeGateway ?? gateway.summary
  const name = gatewayName(summary)
  const rows = checkup.worthDoing.slice(0, 3)

  // Keeps the view shown as the one picked, so the next gateway doesn't ask again.
  const start = () => {
    if (asksView && !chatPreferences.viewChosen) chatPreferences.set('advancedView', chatPreferences.advancedView)
    close()
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-center gap-3 pt-4 text-center">
        {bots.length > 0 && (
          <div aria-hidden="true" className="flex -space-x-2.5">
            {bots.slice(0, 5).map((bot) => (
              <AgentAvatar key={bot.id} contact={bot} size={52} showsStatus={false} className="rounded-full ring-2 ring-window" />
            ))}
          </div>
        )}
        <DialogTitle className="text-[28px] font-bold text-ink">You’re in</DialogTitle>
        <DialogDescription className={gateway.contacts.length ? 'text-[14px] text-secondary-ink' : 'sr-only'}>
          {gateway.contacts.length ? `${bots.length} ${bots.length === 1 ? 'Bot' : 'Bots'} on ${name}` : `Signed in to ${name}`}
        </DialogDescription>
      </div>
      {asksView && (
        <SettingsSection title="View" footer="You can change it in Settings › General.">
          <ViewChoice />
        </SettingsSection>
      )}
      {!online ? (
        <SettingsSection title="Worth doing">
          <SettingsNote>Checks when you’re back online.</SettingsNote>
        </SettingsSection>
      ) : !checkup.hasChecked ? (
        <PlainSection label="Checkup">
          <p role="status" className="flex items-center gap-2 px-3.5 py-2.5 text-[13px] text-secondary-ink">
            <Spinner />
            Checking Hermes…
          </p>
        </PlainSection>
      ) : (
        rows.length > 0 && (
          <SettingsSection title="Worth doing">
            {rows.map((row) => (
              <WorthDoingRow key={row.kind} gateway={gateway} row={row} name={name} />
            ))}
          </SettingsSection>
        )
      )}
      <Button type="button" size="lg" className="w-full" onClick={start}>
        Start Chatting
      </Button>
    </div>
  )
}
