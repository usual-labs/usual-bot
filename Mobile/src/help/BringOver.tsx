/**
 * Bring Over: another bot's Bots, what they know, their skills and routines. Hermes's importer does
 * it, run by the main Bot in its chat, where each command asks first. A Grok Bot's export is read
 * here, so you see what comes before anything is sent.
 */
import * as Clipboard from 'expo-clipboard'
import { useEffect, useState } from 'react'
import { bringOverRequests } from '@/features/bringOver/BringOverFlow'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { describeError } from '@/gateway/errors'
import { showBot } from '@/model/bots/editing'
import { type BringOverSource, bringOverSources, grokBotExportMessage, listed, localImportMessage, setUpWrittenDownMessage, sourceName, writeItDownMessage } from '@/model/bringOver/bringOverSource'
import { bringOverGrokBots, demoBringOver } from '@/model/bringOver/bringingOver'
import { problemText } from '@/model/bringOver/grokBotExport'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { bringOverProblem, mainBot, mainBotState, sendToMainBot } from '@/model/mainBot'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'
import { stopwatch, watch } from '@/model/watch/watch'
import { attachFrom } from '../composer/attach'
import { sayProblem } from '../kit/dialogs'
import { Form } from '../kit/Form'
import { DoneMark, RowButton, Said } from '../kit/more'
import { type Page, usePages } from '../kit/pages'
import { Group, Note, PageScroll, Row, TextRow } from '../kit/rows'
import { openChat } from '../navigation'

export const bringOverPage = (): Page => ({ title: 'Bring Over', name: 'bring_over', render: () => <Sources /> })

function Sources() {
  const { push } = usePages()
  const open = (source: BringOverSource) => push(source === 'grok-bot' ? { title: 'Bring Your Grok Bots', name: 'bring_over_grok', render: () => <Flow of={GrokBotSteps} /> } : { title: `Bring Over ${sourceName(source)}`, name: 'bring_over_local', render: () => <Flow of={LocalBot} source={source} /> })
  return (
    <PageScroll>
      <Group title="Where are you coming from?" footer="Hermes brings over your Bots, what they know, their skills and routines.">
        {/* Names only, never logos. */}
        {bringOverSources.map((source) => (
          <Row key={source} label={sourceName(source)} opens onPress={() => open(source)} hint="Shows how to bring it over" />
        ))}
        <Row label="Something Else" detail="Your old bot writes down what it knows" opens onPress={() => push({ title: 'Bring Over Your Bot', name: 'bring_over_other', render: () => <Flow of={WrittenDown} /> })} />
      </Group>
    </PageScroll>
  )
}

interface StepProps {
  gateway: GatewayModel
  source: BringOverSource
}

function Flow({ of: Steps, source = 'openclaw' }: { of: (props: StepProps) => React.ReactNode; source?: BringOverSource }) {
  const gateway = useActiveGateway()
  return gateway ? <Steps key={gateway.id} gateway={gateway} source={source} /> : <PageScroll />
}

const isReady = (gateway: GatewayModel) => bringOverProblem(mainBotState(gateway)) === null

/** Sends to the main Bot, then its chat takes the place of all this. */
function useSending(gateway: GatewayModel) {
  const progress = useModel(bringOverRequests.progress)
  useModel(gateway)
  const send = (what: string, perform: () => Promise<Contact>) => {
    const ms = stopwatch()
    void progress.send(perform, (id) => {
      watch('bring_over.sent', { what, ms: ms() })
      openChat(id, gateway.contact(id)?.name ?? 'Hermes')
    })
  }
  return { progress, send }
}

/** A step: its number, or a check once it's done. */
function Step({ number, isDone = false, title, detail, copies }: { number: number; isDone?: boolean; title: string; detail?: string; copies?: string }) {
  const [isCopied, setCopied] = useState(false)
  const copy = async (text: string) => {
    await Clipboard.setStringAsync(text)
    setCopied(true)
  }
  return <Row label={`${number}. ${title}`} detail={detail} trailing={isDone ? <DoneMark /> : copies ? <RowButton title={isCopied ? 'Copied' : 'Copy'} label="Copy the message for your old bot" onPress={() => void copy(copies)} /> : undefined} />
}

function HermesStep({ gateway }: { gateway: GatewayModel }) {
  const app = useApp()
  return <Step number={1} isDone title="Hermes" detail={`Connected to ${gatewayName(app.activeGateway ?? gateway.summary) || 'Hermes'}`} />
}

function LocalBot({ gateway, source }: StepProps) {
  const { progress, send } = useSending(gateway)
  const name = sourceName(source)
  return (
    <Form action={{ title: 'Preview', isEnabled: isReady(gateway), run: () => send(source, () => sendToMainBot(gateway, localImportMessage(source))) }} isBusy={progress.sending} problem={progress.problem}>
      <Group title={`Hermes reads ${name}’s files, so both need to be on the same computer.`} footer={source === 'openclaw' ? 'Preview asks your main Bot what comes over. You’ll see everything first, and choose whether keys come too.' : 'Preview asks your main Bot what comes over. You’ll see everything before it’s written.'}>
        <HermesStep gateway={gateway} />
        <Step number={2} title={`${name} on the same computer as Hermes`} />
        <Step number={3} title="Preview, then say go in the chat" />
      </Group>
      <MainBotNotice gateway={gateway} />
    </Form>
  )
}

function FileRow({ name, problem, remove }: { name: string; problem?: string | null; remove: () => void }) {
  return <Row label={name} symbol="doc.text" detail={problem ? <Said tone="danger">{problem}</Said> : undefined} trailing={<RowButton title="Remove" label={`Remove ${name}`} onPress={remove} />} />
}

const pickFiles = async () => {
  try {
    return (await attachFrom('files')).files
  } catch (error) {
    sayProblem('The files weren’t added', error)
    return []
  }
}

/** Grok Bot keeps everything in its cloud and has no export button: each packs itself up when asked, in Hermes's own words. */
function GrokBotSteps({ gateway }: StepProps) {
  const { progress } = useSending(gateway)
  const { push } = usePages()
  const { readable, exports } = progress
  useEffect(() => {
    // The demo's two exports, there from the start.
    if (gateway.isDemo && progress.exports.length === 0) void progress.addExports(demoBringOver.files)
  }, [gateway, progress])
  const add = async () => {
    try {
      await progress.addExports(await pickFiles())
      watch('bring_over.files', { files: progress.exports.length, readable: progress.readable.length })
    } catch (error) {
      sayProblem('A file couldn’t be read', error)
    }
  }
  return (
    <Form action={{ title: 'Continue', isEnabled: readable.length > 0, run: () => push({ title: 'Ready to Bring Over', name: 'bring_over_preview', render: () => <Flow of={GrokBotPreviewed} /> }) }}>
      <Group title="Three steps. Nothing changes in Grok Bot.">
        <HermesStep gateway={gateway} />
        <Step number={2} title="Ask each Grok Bot to pack up" detail="Paste this message in each one’s chat" copies={grokBotExportMessage} />
        <Step number={3} isDone={readable.length > 0} title="Add the files they write" />
        {exports.map((file) => (
          <FileRow key={file.id} name={file.attachment.name} problem={file.result.ok ? null : problemText(file.result.problem)} remove={() => progress.removeExport(file.id)} />
        ))}
        <Row label="Add Files…" symbol="plus" tone="accent" onPress={() => void add()} />
      </Group>
    </Form>
  )
}

/** What the files bring over, before anything is sent or written. */
function GrokBotPreviewed({ gateway }: StepProps) {
  const { progress, send } = useSending(gateway)
  const { preview, refused } = progress
  const count = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`
  return (
    <Form action={{ title: 'Bring Over', isEnabled: preview.bots.length > 0 && isReady(gateway), run: () => send('grok-bot', () => bringOverGrokBots(gateway, preview, progress.readable)) }} isBusy={progress.sending} problem={progress.problem}>
      <Group title={`From ${listed(preview.names)}. Nothing is written yet.`}>
        <Row label={count(preview.bots.length, 'Bot', 'Bots')} detail="Same names and roles" symbol="person.2" />
        <Row label="What they know about you" detail={count(preview.notes, 'note', 'notes')} symbol="lock" />
        <Row label="Skills" detail={String(preview.skills)} symbol="sparkles" />
        <Row label="Routines" detail={`${preview.routines} · paused until you turn them on`} symbol="clock" />
      </Group>
      <Group title="Stays behind">
        <Row label="Event routines and sign-ins" detail={preview.leftBehindSummary} symbol="arrow.uturn.backward" />
      </Group>
      {refused.length > 0 && (
        <Group title="Not coming">
          {refused.map((file) => (
            <Row key={file.name} label={file.name} detail={problemText(file.problem)} symbol="exclamationmark.triangle" />
          ))}
        </Group>
      )}
      <MainBotNotice gateway={gateway} />
    </Form>
  )
}

/** Any other bot writes down what it knows, and the main Bot sets that up here. */
function WrittenDown({ gateway }: StepProps) {
  const { progress, send } = useSending(gateway)
  const { writtenDown, writtenFiles } = progress
  const hasAnswer = writtenDown.trim() !== '' || writtenFiles.length > 0
  return (
    <Form action={{ title: 'Send', isEnabled: hasAnswer && isReady(gateway), run: () => send('other', () => sendToMainBot(gateway, setUpWrittenDownMessage(writtenDown), writtenFiles)) }} isBusy={progress.sending} problem={progress.problem}>
      <Group title="Your old bot writes down what it knows.">
        <HermesStep gateway={gateway} />
        <Step number={2} title="Ask your old bot to write it down" detail="Paste this message in its chat" copies={writeItDownMessage} />
        <Step number={3} isDone={hasAnswer} title="Add what it writes" />
      </Group>
      <Group footer={`${mainBot(gateway)?.name ?? 'Your main Bot'} sets it up here, with routines paused.`}>
        <TextRow label="What it wrote" isHidden multiline placeholder="Paste what it wrote" value={writtenDown} onChangeText={(text) => progress.setWrittenDown(text)} />
        {writtenFiles.map((file) => (
          <FileRow key={file.id} name={file.name} remove={() => progress.removeWrittenFile(file.id)} />
        ))}
        <Row label="Add File…" symbol="plus" tone="accent" onPress={() => void pickFiles().then((files) => progress.addWrittenFiles(files))} />
      </Group>
      <MainBotNotice gateway={gateway} />
    </Form>
  )
}

/** The main Bot hidden or missing: what's wrong and the one thing to do. */
function MainBotNotice({ gateway }: { gateway: GatewayModel }) {
  const [isFixing, setFixing] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const state = mainBotState(gateway)
  const words = bringOverProblem(state)
  if (!words) return null
  const fix = async () => {
    setProblem(null)
    if (state.kind !== 'hidden') return gateway.readRosterSoon()
    setFixing(true)
    try {
      await showBot(gateway, state.bot)
    } catch (error) {
      setProblem(describeError(error))
    }
    setFixing(false)
  }
  return (
    <Group>
      <Note tone="ink">{words}</Note>
      <Row label={state.kind === 'hidden' ? `Show ${state.bot.name}` : 'Check Again'} tone="accent" isBusy={isFixing} disabled={isFixing} onPress={() => void fix()} />
      {problem && <Note tone="danger">{problem}</Note>}
    </Group>
  )
}
