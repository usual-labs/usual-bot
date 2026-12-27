/**
 * Port of UsualUI/Connect/SetupCode.swift's `SetupConfirmation`: "Add hermes.example.com?" for a
 * scanned code, over the connect screen or the app. Nothing connects until you say yes. The title
 * names the host as the code spells it; the name a code gives is anyone's choice, so it shows only
 * below. A code that can't be used says why.
 */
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
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { type GatewaySetup, gatewaySetups, isUnencrypted, type SetupChoice, setupChoice, setupHost } from '@/model/setup/gatewaySetup'
import { thisDevice } from '@/lib/desktop'

export function setupTitle(choice: SetupChoice, host: string): string {
  switch (choice.kind) {
    case 'add':
      return `Add ${host}?`
    case 'switchTo':
      return `Switch to ${host}?`
    case 'inUse':
      return `You’re Using ${host}`
    case 'full':
      return `Can’t Add ${host}`
  }
}

export function setupLines(choice: SetupChoice, setup: GatewaySetup): string[] {
  const address = setup.address
  switch (choice.kind) {
    case 'switchTo':
      return [thisDevice ? `${address} is already in Usual Bot.` : `${address} is already on this Usual Bot server.`]
    case 'inUse':
      return [thisDevice ? `Usual Bot is already connected to ${address}.` : `This page is already connected to ${address}.`]
    case 'full':
      return ['Usual Bot connects to two gateways at most. Sign out of one in Settings first.']
    case 'add': {
      const lines = [`${address}. You’ll sign in to it next.`]
      if (isUnencrypted(setup)) lines.push('It uses plain http, so others on the same network could read what you send. Add it only if you trust this network.')
      if (setup.name) lines.push(`The code calls it “${setup.name}”, the name it will have here.`)
      return lines
    }
  }
}

export function SetupConfirmationHost() {
  const app = useApp()
  const setups = useModel(gatewaySetups(app))
  const offer = setups.offer
  const choice = offer ? setupChoice(app, offer) : null
  const asks = choice?.kind === 'add' || choice?.kind === 'switchTo'
  return (
    <>
      {/* Closing after Add or Switch leaves what accepting showed (the demo's "can't" line). */}
      <AlertDialog open={offer !== null} onOpenChange={(open) => !open && setups.offer !== null && setups.dismiss()}>
        <AlertDialogContent className="bg-floating shadow-float">
          {offer && choice && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle className="[overflow-wrap:anywhere]">{setupTitle(choice, setupHost(offer))}</AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div className="flex flex-col gap-2 [overflow-wrap:anywhere]">
                    {setupLines(choice, offer).map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                {asks ? (
                  <>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => setups.accept()}>{choice.kind === 'add' ? 'Add' : 'Switch'}</AlertDialogAction>
                  </>
                ) : (
                  <AlertDialogAction onClick={() => setups.dismiss()}>OK</AlertDialogAction>
                )}
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={setups.problem !== null && offer === null} onOpenChange={(open) => !open && setups.dismiss()}>
        <AlertDialogContent className="bg-floating shadow-float">
          <AlertDialogHeader>
            <AlertDialogTitle>Can’t Use This Code</AlertDialogTitle>
            <AlertDialogDescription>{setups.problem}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => setups.dismiss()}>OK</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
