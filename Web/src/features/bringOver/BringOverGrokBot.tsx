/**
 * Port of UsualUI/BringOver/BringOverGrokBot.swift: Grok Bot keeps everything in its cloud account
 * and has no export button, so each Bot packs itself up when asked, in Hermes's own words. You add
 * the files it writes, picked or dropped; the page reads them, and shows what they bring over
 * before anything is sent or written.
 */
import { AlertTriangle, Clock, Lock, Plus, Sparkles, Undo2, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CopyButton } from '@/components/CopyButton'
import { Button } from '@/components/ui/button'
import type { BringOverFlowProps } from '@/features/bringOver/BringOverFlow'
import { BringOverCountRow, BringOverCounts, BringOverFileRow, BringOverProblem, BringOverStep, BringOverSteps, HermesStep, MainBotNotice } from '@/features/bringOver/BringOverParts'
import { attachmentsFrom } from '@/features/composer/attachments'
import { SheetForm } from '@/features/profile/SheetForm'
import { useIsPhone } from '@/features/shell/navigation'
import { cn } from '@/lib/utils'
import { grokBotExportMessage, listed } from '@/model/bringOver/bringOverSource'
import { bringOverGrokBots, demoBringOver } from '@/model/bringOver/bringingOver'
import { problemText } from '@/model/bringOver/grokBotExport'
import { bringOverProblem, mainBotState } from '@/model/mainBot'
import { useModel } from '@/model/observable'

const back = 'Back to where you’re coming from'

export function GrokBotSteps({ gateway, progress, connect, getHermes, close }: BringOverFlowProps) {
  useModel(progress)
  const isPhone = useIsPhone()
  const input = useRef<HTMLInputElement>(null)
  const [dropping, setDropping] = useState(false)
  const readable = progress.readable

  // The demo's two exports, there from the start.
  useEffect(() => {
    if (gateway?.isDemo && progress.exports.length === 0) void progress.addExports(demoBringOver.files)
  }, [gateway, progress])

  const add = async (files: readonly File[]) => {
    if (files.length > 0) await progress.addExports(await attachmentsFrom(files))
  }

  return (
    <SheetForm
      title="Bring your Grok Bots"
      back={{ label: back, perform: () => progress.go({ kind: 'sources' }) }}
      cancel={close}
      action={{ title: 'Continue', enabled: gateway !== null && readable.length > 0, perform: () => progress.go({ kind: 'grokPreview' }) }}
    >
      <div
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          setDropping(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDropping(false)
          void add([...event.dataTransfer.files])
        }}
        className={cn('flex flex-col gap-2 rounded-xl', dropping && 'outline-2 outline-offset-4 outline-ink/40 outline-dashed')}
      >
        <BringOverSteps title="Three steps. Nothing changes in Grok Bot.">
          <HermesStep gateway={gateway} connect={connect} getHermes={getHermes} />
          <BringOverStep
            number={2}
            title="Ask each Grok Bot to pack up"
            detail="Paste this message in each one’s chat"
            trailing={<CopyButton text={grokBotExportMessage} accessibleLabel="Copy the message for your Grok Bots" />}
          />
          <BringOverStep number={3} done={readable.length > 0} title="Add the files they write">
            <div className="flex flex-col gap-1.5 pt-1">
              {progress.exports.map((file) => (
                <BringOverFileRow key={file.id} name={file.attachment.name} problem={file.result.ok ? null : problemText(file.result.problem)} remove={() => progress.removeExport(file.id)} />
              ))}
              <div>
                <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={() => input.current?.click()}>
                  <Plus aria-hidden="true" />
                  Add Files
                </Button>
              </div>
              <input
                ref={input}
                type="file"
                multiple
                accept=".json,.txt,.md,application/json,text/plain"
                className="hidden"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])]
                  event.target.value = ''
                  void add(files)
                }}
              />
            </div>
          </BringOverStep>
        </BringOverSteps>
        {!isPhone && <p className="px-1 text-[12px] text-secondary-ink">You can also drop the files here.</p>}
      </div>
    </SheetForm>
  )
}

/** What the files bring over, read here, before anything is sent or written. */
export function GrokBotPreviewPage({ gateway, progress, opened, close }: BringOverFlowProps) {
  useModel(progress)
  useModel(gateway)
  const preview = progress.preview
  const ready = gateway !== null && preview.bots.length > 0 && bringOverProblem(mainBotState(gateway)) === null
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
  return (
    <SheetForm
      title="Ready to bring over"
      back={{ label: 'Back to the files', perform: () => progress.go({ kind: 'grokBot' }) }}
      cancel={close}
      action={{
        title: 'Bring Over',
        enabled: ready,
        perform: () => gateway && void progress.send(() => bringOverGrokBots(gateway, preview, progress.readable), opened)
      }}
      busy={progress.sending ? 'Sending…' : null}
    >
      <BringOverCounts title={`From ${listed(preview.names)}. Nothing is written yet.`}>
        <BringOverCountRow icon={Users} title={plural(preview.bots.length, 'Bot', 'Bots')} detail="Same names and roles" />
        <BringOverCountRow icon={Lock} title="What they know about you" detail={plural(preview.notes, 'note', 'notes')} />
        <BringOverCountRow icon={Sparkles} title="Skills" detail={String(preview.skills)} />
        <BringOverCountRow icon={Clock} title="Routines" detail={`${preview.routines} · paused until you turn them on`} />
      </BringOverCounts>
      <BringOverCounts title="Stays behind">
        <BringOverCountRow icon={Undo2} title="Event routines and sign-ins" detail={preview.leftBehindSummary} />
      </BringOverCounts>
      {progress.refused.length > 0 && (
        <BringOverCounts title="Not coming">
          {progress.refused.map((file) => (
            <BringOverCountRow key={file.name} icon={AlertTriangle} title={file.name} detail={problemText(file.problem)} />
          ))}
        </BringOverCounts>
      )}
      {gateway && <MainBotNotice gateway={gateway} />}
      <BringOverProblem text={progress.problem} />
    </SheetForm>
  )
}
