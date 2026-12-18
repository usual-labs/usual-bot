/**
 * Port of UsualUI/BringOver/BringOverPages.swift. OpenClaw, OpenBot, Claude Code, Codex and Cursor
 * keep their files on a computer, which Hermes's importer reads there: the main Bot runs its
 * preview and tells you what would come over, and nothing is written until you say go in its chat.
 * Any other bot writes down what it knows, and the main Bot sets that up here.
 */
import { Plus } from 'lucide-react'
import { useId, useRef } from 'react'
import { CopyButton } from '@/components/CopyButton'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { BringOverFlowProps } from '@/features/bringOver/BringOverFlow'
import { BringOverFileRow, BringOverProblem, BringOverStep, BringOverSteps, HermesStep, MainBotNotice } from '@/features/bringOver/BringOverParts'
import { attachmentsFrom } from '@/features/composer/attachments'
import { SheetForm } from '@/features/profile/SheetForm'
import { type BringOverSource, localImportMessage, setUpWrittenDownMessage, sourceName, writeItDownMessage } from '@/model/bringOver/bringOverSource'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { bringOverProblem, mainBot, mainBotState, sendToMainBot } from '@/model/mainBot'
import { useModel } from '@/model/observable'

const back = 'Back to where you’re coming from'

function mainBotIsReady(gateway: GatewayModel | null): boolean {
  return gateway !== null && bringOverProblem(mainBotState(gateway)) === null
}

export function LocalBotPage({ gateway, progress, connect, getHermes, opened, close, source }: BringOverFlowProps & { source: BringOverSource }) {
  useModel(progress)
  useModel(gateway)
  const name = sourceName(source)
  return (
    <SheetForm
      title={`Bring over ${name}`}
      back={{ label: back, perform: () => progress.go({ kind: 'sources' }) }}
      cancel={close}
      action={{
        title: 'Show What Comes Over',
        enabled: mainBotIsReady(gateway),
        perform: () => gateway && void progress.send(() => sendToMainBot(gateway, localImportMessage(source)), opened)
      }}
      busy={progress.sending ? 'Sending…' : null}
    >
      <BringOverSteps title={`Hermes reads ${name}’s files, so both need to be on the same computer.`}>
        <HermesStep gateway={gateway} connect={connect} getHermes={getHermes} />
        <BringOverStep number={2} title={`${name} on the same computer as Hermes`} />
        <BringOverStep
          number={3}
          title="Bring it over"
          detail={source === 'openclaw' ? 'You’ll see everything first, and choose whether keys come too.' : 'You’ll see everything before it’s written.'}
        />
      </BringOverSteps>
      {gateway && <MainBotNotice gateway={gateway} />}
      <BringOverProblem text={progress.problem} />
    </SheetForm>
  )
}

export function WrittenDownPage({ gateway, progress, connect, getHermes, opened, close }: BringOverFlowProps) {
  useModel(progress)
  useModel(gateway)
  const input = useRef<HTMLInputElement>(null)
  const fieldId = useId()
  const hasAnswer = progress.writtenDown.trim() !== '' || progress.writtenFiles.length > 0
  const botName = (gateway && mainBot(gateway)?.name) || 'Hermes'
  const send = () => {
    if (!gateway) return
    const text = setUpWrittenDownMessage(progress.writtenDown)
    const files = progress.writtenFiles
    void progress.send(() => sendToMainBot(gateway, text, files), opened)
  }
  return (
    <SheetForm
      title="Bring over your bot"
      back={{ label: back, perform: () => progress.go({ kind: 'sources' }) }}
      cancel={close}
      // Return goes on a new line in what it wrote, so the button isn't the form's default.
      action={{ title: `Send to ${botName}`, enabled: hasAnswer && mainBotIsReady(gateway), isDefault: false, perform: send }}
      busy={progress.sending ? 'Sending…' : null}
    >
      <BringOverSteps title="Your old bot writes down what it knows.">
        <HermesStep gateway={gateway} connect={connect} getHermes={getHermes} />
        <BringOverStep
          number={2}
          title="Ask your old bot to write it down"
          detail="Paste this message in its chat"
          trailing={<CopyButton text={writeItDownMessage} accessibleLabel="Copy the message for your old bot" />}
        />
        <BringOverStep number={3} done={hasAnswer} title="Add what it writes" />
      </BringOverSteps>
      <section className="flex flex-col gap-2">
        <label htmlFor={fieldId} className="sr-only">
          What it wrote
        </label>
        <Textarea id={fieldId} rows={6} className="max-h-72 min-h-24" placeholder="Paste what it wrote" value={progress.writtenDown} onChange={(event) => progress.setWrittenDown(event.target.value)} />
        {progress.writtenFiles.map((file) => (
          <BringOverFileRow key={file.id} name={file.name} remove={() => progress.removeWrittenFile(file.id)} />
        ))}
        <div>
          <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={() => input.current?.click()}>
            <Plus aria-hidden="true" />
            Add File
          </Button>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          accept=".md,.txt,.json,text/plain,text/markdown"
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ''
            if (files.length > 0) void attachmentsFrom(files).then((picked) => progress.addWrittenFiles(picked))
          }}
        />
        <p className="text-[12px] text-secondary-ink">Your main Bot sets it up here, with routines paused.</p>
      </section>
      {gateway && <MainBotNotice gateway={gateway} />}
      <BringOverProblem text={progress.problem} />
    </SheetForm>
  )
}
