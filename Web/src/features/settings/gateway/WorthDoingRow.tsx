/**
 * Port of UsualUI/Settings/WorthDoingRow.swift: one thing worth doing on the gateway, with its one
 * button, in Settings › Gateway and You're In. Install and Update ask first in one sentence, then
 * show how they're getting on in the row. Config problems and plugin updates open their list.
 *
 * The Mac's "iPhone can't connect" row isn't here: our server dials the gateway, so every browser
 * reaches it however it's bound.
 */
import { Check, Loader2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/features/settings/gateway/Confirm'
import { ConfigProblemsDialog, PluginUpdatesDialog } from '@/features/settings/gateway/CheckupDialogs'
import { cn } from '@/lib/utils'
import { type GatewayCheckup, gatewayCheckup, type WorthDoing } from '@/model/checkup/GatewayCheckup'
import { updateCanCancel } from '@/model/checkup/hermesUpdate'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

/** "In Ops", "In Ops and Forge", or "In 3 Bots". */
function inBots(checkup: GatewayCheckup, profiles: string[]): string {
  const names = profiles.map((profile) => checkup.botName(profile))
  if (names.length === 1) return `In ${names[0]}`
  if (names.length === 2) return `In ${names[0]} and ${names[1]}`
  return `In ${plural(names.length, 'Bot')}`
}

export function worthDoingTitle(checkup: GatewayCheckup, row: WorthDoing): string {
  switch (row.kind) {
    case 'notifications':
      return 'Notifications with the app closed'
    case 'hermesUpdate':
      return row.version ? `Hermes ${row.version} is out` : 'A Hermes update is out'
    case 'configProblems':
      return plural(row.count, 'config problem')
    case 'pluginUpdates': {
      const updates = checkup.plugins.rows.filter((item) => item.check.needsFixing === null).length
      return updates > 0 ? plural(updates, 'plugin update') : 'A plugin needs a look'
    }
  }
}

export type Tone = 'secondary' | 'needsYou' | 'danger'

export function worthDoingLine(checkup: GatewayCheckup, row: WorthDoing): [string, Tone] | null {
  switch (row.kind) {
    case 'notifications': {
      const progress = checkup.pluginProgress
      if (!progress) return [row.isUpdate ? 'The Usual Bot plugin has an update' : 'Needs the Usual Bot plugin', 'secondary']
      if (progress.kind === 'installing') return [row.isUpdate ? 'Updating the plugin…' : 'Installing the plugin…', 'secondary']
      if (progress.kind === 'restarting') return ['Restarting Hermes…', 'secondary']
      if (progress.kind === 'needsRestart') return ['Installed. Restart Hermes to finish.', 'needsYou']
      if (progress.kind === 'done') return ['On', 'secondary']
      return [progress.message, 'danger']
    }
    case 'hermesUpdate': {
      const progress = checkup.updateProgress
      if (!progress) return row.current ? [`You have ${row.current}`, 'secondary'] : null
      switch (progress.kind) {
        case 'starting':
          return ['Starting…', 'secondary']
        case 'waiting':
          return [`Waiting for ${plural(progress.count, 'reply', 'replies')} to finish`, 'secondary']
        case 'updating':
          return ['Updating…', 'secondary']
        case 'restarting':
          return ['Restarting Hermes…', 'secondary']
        case 'done':
          return [progress.version ? `Updated to ${progress.version}` : 'Updated', 'secondary']
        case 'cancelled':
          return ['Update cancelled', 'secondary']
        case 'failed':
          return [progress.message, 'danger']
      }
      return null
    }
    case 'configProblems':
      return [inBots(checkup, checkup.config.bots.map((bot) => bot.profile)), 'secondary']
    case 'pluginUpdates': {
      const plugins = checkup.plugins
      const steps = [...plugins.progress.values()]
      if (plugins.isRunning) return ['Updating…', 'secondary']
      if (plugins.needsRestart) return ['Restart Hermes to finish.', 'needsYou']
      if (steps.length && !plugins.waiting.length) return ['Updated', 'secondary']
      return [inBots(checkup, [...new Set(plugins.rows.map((item) => item.profile))]), 'secondary']
    }
  }
}

export function Spinner({ label }: { label?: string }) {
  return <Loader2 aria-label={label} aria-hidden={label ? undefined : true} className="size-4 shrink-0 text-secondary-ink motion-safe:animate-spin" />
}

export function DoneMark() {
  return <Check aria-label="Done" className="size-4 shrink-0 text-ink" />
}

export function WorthDoingRow({ gateway, row, name }: { gateway: GatewayModel; row: WorthDoing; name: string }) {
  const checkup = useModel(gatewayCheckup(gateway))
  const [confirms, setConfirms] = useState(false)
  const [runningWork, setRunningWork] = useState<number | null>(null)
  const [isAsking, setIsAsking] = useState(false)
  const [list, setList] = useState(false)
  const online = checkup.isOnline
  const line = worthDoingLine(checkup, row)

  const ask = () => {
    if (row.kind !== 'hermesUpdate') return setConfirms(true)
    // What stops is part of the question, so it's read first.
    setIsAsking(true)
    void checkup.runningWork().then((count) => {
      setRunningWork(count)
      setIsAsking(false)
      setConfirms(true)
    })
  }
  const button = (title: string) => (
    <Button type="button" variant="outline" size="sm" disabled={isAsking || !online} onClick={ask}>
      {title}
    </Button>
  )

  let control: ReactNode
  if (row.kind === 'notifications') {
    const progress = checkup.pluginProgress
    if (progress?.kind === 'installing' || progress?.kind === 'restarting') control = <Spinner label={progress.kind === 'installing' ? 'Installing' : 'Restarting'} />
    else if (progress?.kind === 'done' || progress?.kind === 'needsRestart') control = <DoneMark />
    else if (progress?.kind === 'failed') control = button('Try Again')
    else control = button(row.isUpdate ? 'Update' : 'Install')
  } else if (row.kind === 'hermesUpdate') {
    const progress = checkup.updateProgress
    if (updateCanCancel(progress)) {
      control = (
        <span className="flex items-center gap-2">
          <Spinner label="Updating" />
          <Button type="button" variant="ghost" size="sm" onClick={() => void checkup.cancelUpdate()}>
            Cancel
          </Button>
        </span>
      )
    } else if (progress?.kind === 'restarting') control = <Spinner label="Restarting" />
    else if (progress?.kind === 'done') control = <DoneMark />
    else if (progress?.kind === 'failed') control = button('Try Again')
    else control = button('Update')
  } else {
    control = (
      <Button type="button" variant="outline" size="sm" onClick={() => setList(true)}>
        Review
      </Button>
    )
  }

  const confirmTitle =
    row.kind === 'notifications' ? (row.isUpdate ? 'Update the Usual Bot plugin?' : 'Install the Usual Bot plugin?') : `Update Hermes on ${name}?`
  const confirmMessage =
    row.kind === 'notifications'
      ? 'Hermes adds it to every Bot from GitHub, accepting its “caution” rating, and may restart.'
      : runningWork && runningWork > 0
        ? `Hermes waits for ${plural(runningWork, 'running reply', 'running replies')}, then restarts.`
        : 'Bots stop answering for a minute while Hermes restarts.'
  const run = () => {
    if (row.kind === 'notifications') void checkup.installThePlugin()
    else if (row.kind === 'hermesUpdate') {
      checkup.dismissUpdateProgress()
      checkup.startUpdate()
    }
  }

  return (
    <div className="flex min-h-11 items-center gap-3 px-3.5 py-2 text-[14px]">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-ink">{worthDoingTitle(checkup, row)}</span>
        {line && (
          <span
            role={line[1] === 'danger' ? 'alert' : undefined}
            className={cn('text-[13px] leading-snug', line[1] === 'secondary' && 'text-secondary-ink', line[1] === 'needsYou' && 'text-needs-you-ink', line[1] === 'danger' && 'text-danger')}
          >
            {line[0]}
          </span>
        )}
      </div>
      {control}
      {(row.kind === 'notifications' || row.kind === 'hermesUpdate') && (
        <Confirm open={confirms} onOpenChange={setConfirms} title={confirmTitle} message={confirmMessage} verb={row.kind === 'notifications' && !row.isUpdate ? 'Install' : 'Update'} onConfirm={run} />
      )}
      {row.kind === 'pluginUpdates' && <PluginUpdatesDialog gateway={gateway} open={list} onOpenChange={setList} />}
      {row.kind === 'configProblems' && <ConfigProblemsDialog gateway={gateway} open={list} onOpenChange={setList} />}
    </div>
  )
}

/** Settings › Gateway has something worth doing: a small dot by its entry and on the Settings button. */
export function WorthDoingMark({ count, className }: { count: number; className?: string }) {
  if (count < 1) return null
  return <span role="img" aria-label={`${plural(count, 'thing')} worth doing`} className={cn('inline-block size-2 shrink-0 rounded-full bg-primary', className)} />
}

/** How many things are worth doing on the gateway in use, for its mark. */
export function useWorthDoingCount(gateway: GatewayModel | null): number {
  const checkup = useModel(gateway ? gatewayCheckup(gateway) : null)
  return checkup?.worthDoingCount ?? 0
}
