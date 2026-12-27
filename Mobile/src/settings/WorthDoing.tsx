/** One thing worth doing on the gateway, with its one button: Settings › Gateway and "You're in". The two that are lists open one. */
import { useState } from 'react'
import { ActivityIndicator } from 'react-native'
import { worthDoingLine, worthDoingTitle } from '@/features/settings/gateway/WorthDoingRow'
import { describeError } from '@/gateway/errors'
import { gatewayCheckup, type WorthDoing } from '@/model/checkup/GatewayCheckup'
import { updateCanCancel } from '@/model/checkup/hermesUpdate'
import { type PluginUpdateRow, shortVersion } from '@/model/checkup/pluginUpdates'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { DoneMark, RowButton, Said, type Tone } from '../kit/more'
import { usePages } from '../kit/pages'
import { Group, Note, PageScroll, Row } from '../kit/rows'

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
  const title = worthDoingTitle(checkup, row)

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

  const progress = row.kind === 'notifications' ? checkup.pluginProgress : checkup.updateProgress
  const start = async () => {
    if (row.kind === 'notifications') {
      if (!(await confirm(pluginQuestion(row.isUpdate)))) return
      watch('plugin.install', { update: row.isUpdate })
      await checkup.installThePlugin()
      watch('plugin.install_end', { how: checkup.pluginProgress?.kind })
      return
    }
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
  const verb = progress?.kind === 'failed' ? 'Try Again' : row.kind === 'notifications' && !row.isUpdate ? 'Install' : 'Update'
  const isDone = progress?.kind === 'done' || progress?.kind === 'needsRestart'
  const canCancel = row.kind === 'hermesUpdate' && updateCanCancel(checkup.updateProgress)
  const isRunning = isAsking || (progress !== null && !isDone && progress.kind !== 'failed' && progress.kind !== 'cancelled')
  return (
    <Row
      label={title}
      detail={line && <Said tone={line[1]}>{line[0]}</Said>}
      isBusy={isRunning}
      trailing={canCancel ? <RowButton title="Cancel" label="Cancel the update" onPress={() => void checkup.cancelUpdate()} /> : isDone ? <DoneMark /> : isRunning ? <></> : <RowButton title={verb} label={`${verb}: ${title}`} disabled={!checkup.isOnline} onPress={() => void start()} />}
    />
  )
}

/** Each plugin with an update, in its Bot. */
function PluginUpdates({ gateway }: { gateway: GatewayModel }) {
  const checkup = useModel(gatewayCheckup(gateway))
  const plugins = useModel(checkup.plugins)
  const [restart, setRestart] = useState<{ isRunning: boolean; problem?: string; isElsewhere?: boolean }>({ isRunning: false })
  const waiting = plugins.waiting.length
  const updateAll = async () => {
    if (!(await confirm({ title: `Update ${waiting} plugins?`, message: 'Hermes updates each from where it came, one at a time.', action: 'Update All' }))) return
    watch('plugins.update_all', { count: waiting })
    await plugins.updateAll()
  }
  const restartHermes = async () => {
    if (!(await confirm({ title: 'Restart Hermes?', message: 'Bots stop answering for a moment while it restarts.', action: 'Restart' }))) return
    setRestart({ isRunning: true })
    try {
      // `false`: this Hermes can't be restarted from here.
      setRestart({ isRunning: false, isElsewhere: !(await checkup.restartHermes()) })
    } catch (error) {
      setRestart({ isRunning: false, problem: `Hermes didn’t restart. ${describeError(error)}` })
    }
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
          <Note tone={restart.problem ? 'danger' : restart.isRunning ? 'secondary' : 'needsYou'}>{restart.isRunning ? 'Restarting Hermes…' : (restart.problem ?? (restart.isElsewhere ? 'Restart Hermes where it runs to finish.' : 'Restart Hermes to finish.'))}</Note>
          {!restart.isElsewhere && <Row label="Restart Hermes…" tone="accent" isBusy={restart.isRunning} disabled={restart.isRunning || !checkup.isOnline} onPress={() => void restartHermes()} />}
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
