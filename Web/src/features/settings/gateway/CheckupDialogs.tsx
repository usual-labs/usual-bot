/**
 * Port of UsualUI/Settings/CheckupSheets.swift: behind Settings › Gateway's "plugin updates" and
 * "config problems" rows. Each plugin with an update, in its Bot, with Update, and Update All when
 * there's more than one; a plugin Hermes won't update says why and offers Ask Hermes. Config
 * problems are grouped by Bot, each with Ask Hermes to Fix. Ask Hermes opens once the list closes.
 */
import { CircleX, TriangleAlert } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { describeError } from '@/gateway/errors'
import { Confirm } from '@/features/settings/gateway/Confirm'
import { DoneMark, Spinner } from '@/features/settings/gateway/WorthDoingRow'
import { PlainSection } from '@/features/settings/gateway/PlainSection'
import { SettingsNote, SettingsSection } from '@/features/settings/parts'
import { cn } from '@/lib/utils'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { type PluginUpdateRow, shortVersion } from '@/model/checkup/pluginUpdates'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

function ListDialog({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; children: ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(640px,calc(100%-32px))] overflow-y-auto bg-floating shadow-float sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{description}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5">{children}</div>
        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Closes the list, then asks: Ask Hermes is a sheet of its own. */
function closeThen(onOpenChange: (open: boolean) => void, ask: () => void) {
  onOpenChange(false)
  setTimeout(ask, 0)
}

export function PluginUpdatesDialog({ gateway, open, onOpenChange }: { gateway: GatewayModel; open: boolean; onOpenChange: (open: boolean) => void }) {
  const checkup = useModel(gatewayCheckup(gateway))
  const plugins = useModel(checkup.plugins)
  const [confirmsAll, setConfirmsAll] = useState(false)
  const [confirmsRestart, setConfirmsRestart] = useState(false)
  const [isRestarting, setIsRestarting] = useState(false)
  // This Hermes has no restart route, so the line says to restart it where it runs.
  const [canRestart, setCanRestart] = useState(true)
  const [restartProblem, setRestartProblem] = useState<string | null>(null)
  const online = checkup.isOnline
  const waiting = plugins.waiting.length

  const restart = () => {
    setIsRestarting(true)
    setRestartProblem(null)
    checkup.restartHermes().then(
      (restarted) => {
        if (!restarted) setCanRestart(false)
        setIsRestarting(false)
      },
      (error: unknown) => {
        setRestartProblem(`Hermes didn’t restart. ${describeError(error)}`)
        setIsRestarting(false)
      }
    )
  }

  return (
    <ListDialog open={open} onOpenChange={onOpenChange} title="Plugin Updates" description="Each plugin with an update, in its Bot.">
      <PlainSection label="Plugins" footer="The Usual Bot plugin updates from its own row.">
        {plugins.rows.map((row) => (
          <PluginUpdateLine key={row.id} gateway={gateway} row={row} ask={(problem) => closeThen(onOpenChange, () => checkup.askToFixPlugin(row, problem))} />
        ))}
        {waiting > 1 && (
          <div className="px-3.5 py-2.5">
            <Button type="button" variant="outline" size="sm" disabled={!online || plugins.isUpdatingAll} onClick={() => setConfirmsAll(true)}>
              Update All…
            </Button>
            <Confirm
              open={confirmsAll}
              onOpenChange={setConfirmsAll}
              title={`Update ${waiting} plugins?`}
              message="Hermes updates each from where it came, one at a time."
              verb="Update All"
              onConfirm={() => void plugins.updateAll()}
            />
          </div>
        )}
      </PlainSection>
      {plugins.needsRestart && (
        <PlainSection label="Restart">
          <div className="flex min-h-11 items-center gap-3 px-3.5 py-2 text-[14px]">
            <span
              role={restartProblem ? 'alert' : 'status'}
              className={cn('min-w-0 flex-1', isRestarting ? 'text-secondary-ink' : restartProblem ? 'text-danger' : 'text-needs-you-ink')}
            >
              {isRestarting ? 'Restarting Hermes…' : (restartProblem ?? (canRestart ? 'Restart Hermes to finish.' : 'Restart Hermes where it runs to finish.'))}
            </span>
            {isRestarting ? (
              <Spinner label="Restarting" />
            ) : (
              canRestart && (
                <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => setConfirmsRestart(true)}>
                  Restart
                </Button>
              )
            )}
          </div>
          <Confirm open={confirmsRestart} onOpenChange={setConfirmsRestart} title="Restart Hermes?" message="Bots stop answering for a moment while it restarts." verb="Restart" onConfirm={restart} />
        </PlainSection>
      )}
    </ListDialog>
  )
}

/** One plugin: its name, versions and Bot, how its update is getting on, and its one button. */
function PluginUpdateLine({ gateway, row, ask }: { gateway: GatewayModel; row: PluginUpdateRow; ask: (problem: string | null) => void }) {
  const checkup = useModel(gatewayCheckup(gateway))
  const plugins = useModel(checkup.plugins)
  const [confirms, setConfirms] = useState(false)
  const progress = plugins.progress.get(row.id) ?? null
  const bot = checkup.botName(row.profile)
  const online = checkup.isOnline
  const [current, latest] = [shortVersion(row.check.current), shortVersion(row.check.latest)]
  const versions = current && latest ? `${current} → ${latest}` : latest ? `Version ${latest} is out` : null
  const details = [versions, bot].filter(Boolean).join(' · ')
  const fixing = row.check.needsFixing !== null

  let line: [string, string] | null = null
  // Hermes's own words name a terminal command; they go to the main Bot instead.
  if (fixing) line = ['Its update address changed, so Hermes won’t update it.', 'text-needs-you-ink']
  else if (progress?.kind === 'updating') line = ['Updating…', 'text-secondary-ink']
  else if (progress?.kind === 'done') line = progress.restart ? ['Updated. Restart Hermes to finish.', 'text-needs-you-ink'] : ['Updated', 'text-secondary-ink']
  else if (progress?.kind === 'needsReview') line = [progress.message, 'text-needs-you-ink']
  else if (progress?.kind === 'failed') line = [progress.message, 'text-danger']

  const small = (title: string, perform: () => void, disabled = false) => (
    <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={perform}>
      {title}
    </Button>
  )
  let control: ReactNode
  if (fixing) control = small('Ask Hermes', () => ask(null))
  else if (progress?.kind === 'updating') control = <Spinner label="Updating" />
  else if (progress?.kind === 'done') control = <DoneMark />
  else if (progress?.kind === 'needsReview') control = small('Ask Hermes', () => ask(progress.message))
  else if (progress?.kind === 'failed') control = small('Try Again', () => setConfirms(true), !online)
  else control = small('Update', () => setConfirms(true), !online || plugins.isUpdatingAll)

  return (
    <div className="flex min-h-11 items-center gap-3 px-3.5 py-2 text-[14px]">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-ink">{row.check.name}</span>
        <span className="text-[13px] text-secondary-ink">{details}</span>
        {line && <span className={cn('text-[13px] leading-snug', line[1])}>{line[0]}</span>}
      </div>
      {control}
      <Confirm
        open={confirms}
        onOpenChange={setConfirms}
        title={`Update ${row.check.name} in ${bot}?`}
        message="Hermes updates it from where it came and reloads it."
        verb="Update"
        onConfirm={() => void plugins.update(row)}
      />
    </div>
  )
}

export function ConfigProblemsDialog({ gateway, open, onOpenChange }: { gateway: GatewayModel; open: boolean; onOpenChange: (open: boolean) => void }) {
  const checkup = useModel(gatewayCheckup(gateway))
  const config = useModel(checkup.config)
  const bots = config.bots
  return (
    <ListDialog open={open} onOpenChange={onOpenChange} title="Config Problems" description="What Hermes skips in each Bot’s config.yaml.">
      {bots.map((bot, index) => (
        <SettingsSection key={bot.profile} title={checkup.botName(bot.profile)} footer={index === bots.length - 1 ? 'Hermes skips these parts of each Bot’s config.yaml.' : undefined}>
          {bot.issues.map((issue, line) => {
            const isError = issue.severity === 'error'
            const Icon = isError ? CircleX : TriangleAlert
            return (
              <div key={line} className="flex items-start gap-2.5 px-3.5 py-2.5 text-[14px]">
                <Icon role="img" aria-label={isError ? 'Error' : 'Warning'} className={cn('mt-0.5 size-4 shrink-0', isError ? 'text-danger' : 'text-needs-you-ink')} />
                <div className="flex min-w-0 flex-col items-start gap-1.5">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-ink [overflow-wrap:anywhere]">{issue.message}</span>
                    {issue.hint && <span className="text-[13px] text-secondary-ink">{issue.hint}</span>}
                  </div>
                  <Button type="button" variant="outline" size="sm" disabled={!checkup.isOnline} onClick={() => closeThen(onOpenChange, () => checkup.askToFix(issue, bot.profile))}>
                    Ask Hermes to Fix
                  </Button>
                </div>
              </div>
            )
          })}
        </SettingsSection>
      ))}
      {bots.length === 0 && <SettingsNote>Hermes reads every Bot’s config.yaml as it is.</SettingsNote>}
    </ListDialog>
  )
}
