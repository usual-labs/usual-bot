/** Settings › Labs › Reply shading: long replies with what matters dark and the rest faded, scored with the person's own key. */
import { useEffect, useId, useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { type ScoringService, scoringServices } from '@shared/scoring'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SettingsLink, SettingsNote, SettingsPicker, SettingsRow, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { MessageMarkdown } from '@/features/thread/MessageText'
import type { Shading } from '@/features/thread/shadeMarks'
import { fewerLevels, type Level } from '@/model/chat/shades/replyLevels'
import { replyShades } from '@/model/chat/shades/ReplyShades'
import { useModel } from '@/model/observable'
import { labsWords, type ShadeCount, shadeCounts, type ShadeFade, shadeFades, useLabs } from '@/model/settings/labs'
import { scoringKeys } from '@/model/settings/scoringKeys'

export function ReplyShadingSettings() {
  const labs = useLabs()
  const service = labs.shadesService
  const { label, keysAt } = scoringServices.find(({ value }) => value === service)!
  const keys = useModel(scoringKeys)
  const { problem } = useModel(replyShades)
  const isOn = labs.shades !== null
  const hasKey = keys.saved?.[service] === true
  useEffect(() => {
    if (isOn) scoringKeys.load()
  }, [isOn])
  // Said once: why a key didn't work as it was tried, or why it stopped working since.
  const wrong = keys.problem ?? (hasKey ? problem : null)
  return (
    <SettingsSection
      title={labsWords.shades}
      footer={`Long replies in chats you open go to ${label} to be scored, each with your message before it. It’s asked not to keep them.`}
    >
      <SettingsToggle label={labsWords.shadeReplies} note={labsWords.shadeRepliesNote} checked={isOn} onChange={(on) => labs.setShades(on)} />
      {isOn && (
        <>
          <SettingsPicker
            label={labsWords.shadeCount}
            note={labsWords.shadeCountNote}
            value={String(labs.shadeCount)}
            choices={shadeCounts.map(({ value, label }) => ({ value: String(value), label }))}
            onChange={(value) => labs.setShadeCount(Number(value) as ShadeCount)}
          />
          <SettingsPicker label={labsWords.shadeFade} note={labsWords.shadeFadeNote} value={labs.shadeFade} choices={[...shadeFades]} onChange={(value) => labs.setShadeFade(value as ShadeFade)} />
          <Example count={labs.shadeCount} fade={labs.shadeFade} />
        </>
      )}
      {isOn && (
        <SettingsPicker
          label="Service"
          value={service}
          choices={scoringServices.map(({ value, label }) => ({ value, label }))}
          // What's being said would be about the other one.
          disabled={keys.isTrying}
          onChange={(value) => {
            scoringKeys.forget()
            labs.setShadesService(value as ScoringService)
          }}
        />
      )}
      {isOn && keys.saved && (hasKey ? <SavedKey service={service} label={label} works={keys.works === service && !wrong} /> : <KeyField key={service} service={service} label={label} />)}
      {isOn && wrong && (
        <SettingsNote tone="danger" role="alert">
          {wrong}
        </SettingsNote>
      )}
      {isOn && keys.saved && !hasKey && <SettingsLink href={keysAt}>Get a key</SettingsLink>}
    </SettingsSection>
  )
}

const example: ReadonlyArray<[string, Level]> = [
  ['Should I publish the new page today?', 'key'],
  ['It loads in half the time, and the form works again.', 'useful'],
  ['I made the pictures smaller and moved them to the top.', 'plain'],
  ['It was a fun one to work on.', 'quiet']
]
const exampleText = example.map(([line]) => line).join('\n\n')

/** What the two choices do, drawn as a reply is: a chat isn't in sight here. */
function Example({ count, fade }: { count: ShadeCount; fade: ShadeFade }) {
  const shading = useMemo((): Shading => ({ sentences: example.map(([line]) => line), levels: example.map(([, level]) => fewerLevels(level, count)) }), [count])
  return (
    <div role="group" aria-label="Example reply" className="px-3.5 py-3">
      <MessageMarkdown text={exampleText} shading={shading} className={`fade-${fade}`} />
    </div>
  )
}

function SavedKey({ service, label, works }: { service: ScoringService; label: string; works: boolean }) {
  const { isTrying } = useModel(scoringKeys)
  return (
    <SettingsRow label="API key">
      {works ? (
        <span className="flex items-center gap-1 text-online">
          <Check className="size-4" aria-hidden="true" />
          Working
        </span>
      ) : (
        <span className="text-secondary-ink">Saved</span>
      )}
      <Button type="button" size="sm" variant="outline" disabled={isTrying} aria-label={`Test the ${label} key`} onClick={() => void scoringKeys.test(service).then((works) => works && announce('The key works'))}>
        {isTrying ? 'Testing…' : 'Test'}
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={isTrying} aria-label={`Remove the ${label} key`} onClick={() => void scoringKeys.remove(service)}>
        Remove
      </Button>
    </SettingsRow>
  )
}

function KeyField({ service, label }: { service: ScoringService; label: string }) {
  const id = useId()
  const [key, setKey] = useState('')
  const { isTrying } = useModel(scoringKeys)
  return (
    <form
      className="flex min-h-11 items-center gap-3 px-3.5 py-2 text-[14px] text-ink"
      onSubmit={(event) => {
        event.preventDefault()
        if (key.trim() === '' || isTrying) return
        void scoringKeys.save(service, key).then((works) => works && announce('Key saved. It works.'))
      }}
    >
      <label htmlFor={id} className="shrink-0">
        API key
      </label>
      <Input
        id={id}
        type="password"
        // `new-password` keeps a password manager from filling in one of its own.
        autoComplete="new-password"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder={`Paste your ${label} key`}
        value={key}
        onChange={(event) => setKey(event.target.value)}
        className="flex-1 text-[14px]"
      />
      <Button type="submit" size="sm" disabled={key.trim() === '' || isTrying}>
        {isTrying ? 'Testing…' : 'Save'}
      </Button>
    </form>
  )
}
