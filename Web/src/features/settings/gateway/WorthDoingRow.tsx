/**
 * Port of UsualUI/Settings/WorthDoingRow.swift: one thing worth doing on the gateway, with its one
 * button, in Settings › Gateway and You're In. Fix and Update of the Usual Bot plugin draft a message
 * for the main Bot; they don't run Hermes's installer, which is Settings › Plugins'. A Hermes update
 * and a restart ask first, then show how they're getting on in the row. Config problems and plugin
 * updates open their list.
 *
 * The Mac's "iPhone can't connect" row isn't here: our server dials the gateway, so every browser
 * reaches it however it's bound.
 */
import { Check, Loader2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { draftForMainBot } from '@/features/askHermes/draftForMainBot'
import { hasSecretTool } from '@/features/askHermes/secretTool'
import { Confirm } from '@/features/settings/gateway/Confirm'
import { ConfigProblemsDialog, PluginUpdatesDialog } from '@/features/settings/gateway/CheckupDialogs'
import { useRestartQuestion } from '@/features/settings/gateway/RestartHermes'
import { cn } from '@/lib/utils'
import { type GatewayCheckup, gatewayCheckup, type WorthDoing } from '@/model/checkup/GatewayCheckup'
import { updateCanCancel } from '@/model/checkup/hermesUpdate'
import { andList, needsYouMessage, needsYouTitle } from '@/model/checkup/needsYou'
import { restartOwedLine } from '@/model/checkup/restartWords'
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

/** Plugins Hermes can update now, for that row's title. */
export const updatesWaiting = (checkup: GatewayCheckup) => checkup.plugins.rows.filter((item) => item.check.needsFixing === null).length

export type Tone = 'secondary' | 'needsYou' | 'danger'

export function worthDoingLine(checkup: GatewayCheckup, row: WorthDoing): [string, Tone] | null {
  switch (row.kind) {
    case 'pluginMissing': {
      const progress = checkup.pluginProgress
      if (!progress) {
        if (row.profiles.length === 0 || row.profiles.includes('default')) return ['Needs the Usual Bot plugin', 'secondary']
        return [andList(row.profiles.map((profile) => checkup.botName(profile))), 'secondary']
      }
      if (progress.kind === 'installing') return ['Installing the plugin…', 'secondary']
      if (progress.kind === 'restarting') return ['Restarting Hermes…', 'secondary']
      if (progress.kind === 'needsRestart') return ['Installed. Restart Hermes to finish.', 'needsYou']
      if (progress.kind === 'done') return ['On', 'secondary']
      return [progress.message, 'danger']
    }
    case 'pluginBroken':
      return [andList(row.profiles.map((profile) => checkup.botName(profile))), 'secondary']
    case 'usualPluginUpdate':
      return [row.version, 'secondary']
    case 'pluginRestart':
      if (checkup.isRestarting) return ['Restarting Hermes…', 'secondary']
      return checkup.restartProblem ? [checkup.restartProblem, 'danger'] : [restartOwedLine(checkup), 'needsYou']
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

/** `onDraft` takes a drafted message instead of the main Bot's box: Ask Hermes's sheet puts it in its own. */
export function WorthDoingRow({ gateway, row, name, onDraft }: { gateway: GatewayModel; row: WorthDoing; name: string; onDraft?: (message: string) => void }) {
  const checkup = useModel(gatewayCheckup(gateway))
  const [confirms, setConfirms] = useState(false)
  const [runningWork, setRunningWork] = useState<number | null>(null)
  const [isAsking, setIsAsking] = useState(false)
  const [list, setList] = useState(false)
  const online = checkup.isOnline
  const line = worthDoingLine(checkup, row)

  const restart = useRestartQuestion(checkup)

  const ask = () => {
    if (row.kind === 'pluginRestart') return restart.ask()
    // What stops is part of the question, so it's read first.
    setIsAsking(true)
    void checkup.runningWork().then((count) => {
      setRunningWork(count)
      setIsAsking(false)
      setConfirms(true)
    })
  }
  // No question first, and nothing runs: the message waits in the main Bot's box.
  const draft = (title: string) => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={!online}
      onClick={() => {
        const message = needsYouMessage(row, checkup, hasSecretTool(gateway.plugin))
        if (message === null) return
        if (onDraft) onDraft(message)
        else draftForMainBot(gateway, message)
      }}
    >
      {title}
    </Button>
  )
  const button = (title: string) => (
    <Button type="button" variant="outline" size="sm" disabled={isAsking || !online} onClick={ask}>
      {title}
    </Button>
  )

  let control: ReactNode
  if (row.kind === 'pluginMissing' || row.kind === 'pluginBroken') {
    const progress = checkup.pluginProgress
    if (progress?.kind === 'installing' || progress?.kind === 'restarting') control = <Spinner label={progress.kind === 'installing' ? 'Installing' : 'Restarting'} />
    else if (progress?.kind === 'done' || progress?.kind === 'needsRestart') control = <DoneMark />
    else control = draft('Fix')
  } else if (row.kind === 'usualPluginUpdate') control = draft('Update')
  else if (row.kind === 'pluginRestart') {
    control = checkup.isRestarting ? <Spinner label="Restarting" /> : checkup.canRestart ? button('Restart') : null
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

  const confirmMessage = runningWork && runningWork > 0 ? `Hermes waits for ${plural(runningWork, 'running reply', 'running replies')}, then restarts.` : 'Bots stop answering for a minute while Hermes restarts.'
  const run = () => {
    checkup.dismissUpdateProgress()
    checkup.startUpdate()
  }

  return (
    <div className="flex min-h-11 items-center gap-3 px-3.5 py-2 text-[14px]">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-ink">{needsYouTitle(row, (profile) => checkup.botName(profile), updatesWaiting(checkup))}</span>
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
      {row.kind === 'hermesUpdate' && <Confirm open={confirms} onOpenChange={setConfirms} title={`Update Hermes on ${name}?`} message={confirmMessage} verb="Update" onConfirm={run} />}
      {restart.question}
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
