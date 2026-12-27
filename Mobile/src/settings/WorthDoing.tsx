/** One thing worth doing on the gateway, with its one button: Settings › Gateway and "You're in". The two that are lists open one. */
import { useState } from 'react'
import { ActivityIndicator } from 'react-native'
import { draftForMainBot } from '@/features/askHermes/draftForMainBot'
import { hasSecretTool } from '@/features/askHermes/secretTool'
import { updatesWaiting, worthDoingLine } from '@/features/settings/gateway/WorthDoingRow'
import { gatewayCheckup, type WorthDoing } from '@/model/checkup/GatewayCheckup'
import { updateCanCancel } from '@/model/checkup/hermesUpdate'
import { needsYouMessage, needsYouTitle } from '@/model/checkup/needsYou'
import { type PluginUpdateRow, shortVersion } from '@/model/checkup/pluginUpdates'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { DoneMark, RowButton, Said, type Tone } from '../kit/more'
import { usePages } from '../kit/pages'
import { Group, Note, PageScroll, Row } from '../kit/rows'
import { askToRestart } from './restart'

export const pluginQuestion = (isUpdate: boolean) => ({
  title: isUpdate ? 'Update the Usual Bot plugin?' : 'Install the Usual Bot plugin?',
  message: 'Hermes adds it to every Bot from GitHub, accepting its “caution” rating, and may restart.',
  action: isUpdate ? 'Update' : 'Install'
})

export function WorthDoingRow({ gateway, row, name }: { gateway: GatewayModel; row: WorthDoing; name: string }) {
  const checkup = useModel(gatewayCheckup(gateway))
  const { push } = usePages()
  const [isAsking, setAsking] = useState(false)
  const line = worthDoingLine(checkup, row)
  const title = needsYouTitle(row, (profile) => checkup.botName(profile), updatesWaiting(checkup))

  if (row.kind === 'configProblems' || row.kind === 'pluginUpdates') {
    const isConfig = row.kind === 'configProblems'
    const open = () =>
      push(
        isConfig
          ? { title: 'Config Problems', name: 'config_problems', render: () => <ConfigProblems gateway={gateway} /> }
          : { title: 'Plugin Updates', name: 'plugin_updates', render: () => <PluginUpdates gateway={gateway} /> }
      )
    return <Row label={title} detail={line && <Said tone={line[1]}>{line[0]}</Said>} opens onPress={open} />
  }

  const detail = line && <Said tone={line[1]}>{line[0]}</Said>
  const button = (verb: string, run: () => unknown) => <RowButton title={verb} label={`${verb}: ${title}`} disabled={!checkup.isOnline} onPress={() => void run()} />

  if (row.kind === 'pluginRestart') return <Row label={title} detail={detail} isBusy={checkup.isRestarting} trailing={!checkup.isRestarting && checkup.canRestart ? button('Restart', () => askToRestart(checkup)) : <></>} />

  if (row.kind !== 'hermesUpdate') {
    const progress = row.kind === 'usualPluginUpdate' ? null : checkup.pluginProgress
    const isRunning = progress?.kind === 'installing' || progress?.kind === 'restarting'
    const isDone = progress?.kind === 'done' || progress?.kind === 'needsRestart'
    // Nothing runs, and nothing goes: the message waits in the main Bot's box for you.
    const draft = () => {
      const message = needsYouMessage(row, checkup, hasSecretTool(gateway.plugin))
      if (message === null) return
      watch('worth_doing.drafted', { row: row.kind })
      draftForMainBot(gateway, message)
    }
    return <Row label={title} detail={detail} isBusy={isRunning} trailing={isRunning ? <></> : isDone ? <DoneMark /> : button(row.kind === 'usualPluginUpdate' ? 'Update' : 'Fix', draft)} />
  }

  const progress = checkup.updateProgress
  const start = async () => {
    // What stops is part of the question, so it's read first.
    setAsking(true)
    const running = await checkup.runningWork()
    setAsking(false)
    const message = running && running > 0 ? `Hermes waits for ${running} running ${running === 1 ? 'reply' : 'replies'}, then restarts.` : 'Bots stop answering for a minute while Hermes restarts.'
    if (!(await confirm({ title: `Update Hermes on ${name}?`, message, action: 'Update' }))) return
    watch('hermes.update', { running })
    checkup.dismissUpdateProgress()
    checkup.startUpdate()
  }
  const isDone = progress?.kind === 'done'
  const isRunning = isAsking || (progress !== null && !isDone && progress.kind !== 'failed' && progress.kind !== 'cancelled')
  return (
    <Row
      label={title}
      detail={detail}
      isBusy={isRunning}
      trailing={updateCanCancel(progress) ? <RowButton title="Cancel" label="Cancel the update" onPress={() => void checkup.cancelUpdate()} /> : isDone ? <DoneMark /> : isRunning ? <></> : button(progress?.kind === 'failed' ? 'Try Again' : 'Update', start)}
    />
  )
}

/** Each plugin with an update, in its Bot. */
function PluginUpdates({ gateway }: { gateway: GatewayModel }) {
  const checkup = useModel(gatewayCheckup(gateway))
  const plugins = useModel(checkup.plugins)
  const waiting = plugins.waiting.length
  const updateAll = async () => {
    if (!(await confirm({ title: `Update ${waiting} plugins?`, message: 'Hermes updates each from where it came, one at a time.', action: 'Update All' }))) return
    watch('plugins.update_all', { count: waiting })
    await plugins.updateAll()
  }
  return (
    <PageScroll>
      <Group footer="The Usual Bot plugin updates from its own row.">
        {plugins.rows.map((row) => (
          <PluginUpdate key={row.id} gateway={gateway} row={row} />
        ))}
        {plugins.rows.length === 0 && <Note>Every plugin is up to date.</Note>}
        {waiting > 1 && <Row label="Update All…" tone="accent" disabled={!checkup.isOnline || plugins.isUpdatingAll} onPress={() => void updateAll()} />}
      </Group>
      {plugins.needsRestart && (
        <Group>
          <Note tone={checkup.isRestarting ? 'secondary' : checkup.restartProblem ? 'danger' : 'needsYou'}>{checkup.isRestarting ? 'Restarting Hermes…' : (checkup.restartProblem ?? (checkup.canRestart ? 'Restart Hermes to finish.' : 'Restart Hermes where it runs to finish.'))}</Note>
          {checkup.canRestart && <Row label="Restart Hermes…" tone="accent" isBusy={checkup.isRestarting} disabled={checkup.isRestarting || !checkup.isOnline} onPress={() => void askToRestart(checkup)} />}
        </Group>
      )}
    </PageScroll>
  )
}

function PluginUpdate({ gateway, row }: { gateway: GatewayModel; row: PluginUpdateRow }) {
  const checkup = useModel(gatewayCheckup(gateway))
  const plugins = useModel(checkup.plugins)
  const progress = plugins.progress.get(row.id) ?? null
  const bot = checkup.botName(row.profile)
  const [current, latest] = [shortVersion(row.check.current), shortVersion(row.check.latest)]
  const versions = current && latest ? `${current} → ${latest}` : latest ? `Version ${latest} is out` : null
  // Hermes's own words name a terminal command; they go to the main Bot instead.
  const isStuck = row.check.needsFixing !== null
  let line: [string, Tone] | null = null
  if (isStuck) line = ['Its update address changed, so Hermes won’t update it.', 'needsYou']
  else if (progress?.kind === 'updating') line = ['Updating…', 'secondary']
  else if (progress?.kind === 'done') line = progress.restart ? ['Updated. Restart Hermes to finish.', 'needsYou'] : ['Updated', 'secondary']
  else if (progress?.kind === 'needsReview') line = [progress.message, 'needsYou']
  else if (progress?.kind === 'failed') line = [progress.message, 'danger']
  const update = async () => {
    if (await confirm({ title: `Update ${row.check.name} in ${bot}?`, message: 'Hermes updates it from where it came and reloads it.', action: 'Update' })) await plugins.update(row)
  }
  const asks = isStuck || progress?.kind === 'needsReview'
  return (
    <Row
      label={row.check.name}
      detail={
        <>
          <Said>{[versions, bot].filter(Boolean).join(' · ')}</Said>
          {line && <Said tone={line[1]}>{line[0]}</Said>}
        </>
      }
      trailing={
        progress?.kind === 'updating' ? (
          <ActivityIndicator accessibilityLabel="Updating" />
        ) : progress?.kind === 'done' ? (
          <DoneMark />
        ) : asks ? (
          <RowButton title="Ask Hermes" label={`Ask Hermes about ${row.check.name}`} onPress={() => checkup.askToFixPlugin(row, progress?.kind === 'needsReview' ? progress.message : null)} />
        ) : (
          <RowButton title={progress?.kind === 'failed' ? 'Try Again' : 'Update'} label={`Update ${row.check.name} in ${bot}`} disabled={!checkup.isOnline || plugins.isUpdatingAll} onPress={() => void update()} />
        )
      }
    />
  )
}

/** What Hermes skips in each Bot's config.yaml. */
function ConfigProblems({ gateway }: { gateway: GatewayModel }) {
  const checkup = useModel(gatewayCheckup(gateway))
  const { bots } = useModel(checkup.config)
  return (
    <PageScroll>
      {bots.map(({ profile, issues }, index) => (
        <Group key={profile} title={checkup.botName(profile)} footer={index === bots.length - 1 ? 'Hermes skips these parts of each Bot’s config.yaml.' : undefined}>
          {issues.map((issue, line) => (
            <Row
              key={line}
              label={issue.message}
              detail={
                <>
                  {issue.hint && <Said>{issue.hint}</Said>}
                  <RowButton title="Ask Hermes to Fix" disabled={!checkup.isOnline} onPress={() => checkup.askToFix(issue, profile)} />
                </>
              }
              symbol={issue.severity === 'error' ? 'xmark.circle' : 'exclamationmark.triangle'}
              trailing={<></>}
            />
          ))}
        </Group>
      ))}
      {bots.length === 0 && (
        <Group>
          <Note>Hermes reads every Bot’s config.yaml as it is.</Note>
        </Group>
      )}
    </PageScroll>
  )
}
