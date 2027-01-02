/** Settings › Labs › Shade long replies: long replies with what matters dark and the rest faded, scored with the person's own key. */
import { useEffect, useId, useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { type ScoringService, scoringServices } from '@shared/scoring'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SettingsLink, SettingsNote, SettingsPicker, SettingsRow, SettingsToggle } from '@/features/settings/parts'
import { Confirm } from '@/features/settings/gateway/Confirm'
import { useSync } from '@/features/settings/useSync'
import { MessageMarkdown } from '@/features/thread/MessageText'
import type { Shading } from '@/features/thread/shadeMarks'
import { shadeExample } from '@/model/chat/shades/example'
import { fewerLevels } from '@/model/chat/shades/replyLevels'
import { replyShades } from '@/model/chat/shades/ReplyShades'
import { useModel } from '@/model/observable'
import { labsWords, type ShadeCount, shadeCounts, type ShadeFade, shadeFades, useLabs } from '@/model/settings/labs'
import { scoringKeys } from '@/model/settings/scoringKeys'
import { syncedWords } from '@/model/settings/syncedList'

export function ReplyShadingRows() {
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
    <>
      <SettingsToggle label={labsWords.shadeReplies} sync="shades" note={labsWords.shadeRepliesNote(label)} checked={isOn} onChange={(on) => labs.setShades(on)} />
      {isOn && (
        <div role="group" aria-label={labsWords.shadeReplies} className="flex flex-col divide-y divide-border pl-3.5">
          <Example count={labs.shadeCount} fade={labs.shadeFade} />
          <SettingsPicker label={labsWords.shadeCount} value={String(labs.shadeCount)} choices={shadeCounts.map(({ value, label }) => ({ value: String(value), label }))} onChange={(value) => labs.setShadeCount(Number(value) as ShadeCount)} />
          <SettingsPicker label={labsWords.shadeFade} value={labs.shadeFade} choices={[...shadeFades]} onChange={(value) => labs.setShadeFade(value as ShadeFade)} />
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
          {keys.saved && (hasKey ? <SavedKey service={service} label={label} works={keys.works === service && !wrong} /> : <KeyField key={service} service={service} label={label} />)}
          {wrong && (
            <SettingsNote tone="danger" role="alert">
              {wrong}
            </SettingsNote>
          )}
          {keys.saved && !hasKey && <SettingsLink href={keysAt}>Get a key</SettingsLink>}
        </div>
      )}
    </>
  )
}

/** What the two choices do, drawn as a reply is. */
function Example({ count, fade }: { count: ShadeCount; fade: ShadeFade }) {
  const shading = useMemo((): Shading => ({ sentences: shadeExample.sentences, levels: shadeExample.levels.map((level) => fewerLevels(level, count)) }), [count])
  return (
    <div role="group" aria-label="Example reply" className="px-3.5 py-3">
      <MessageMarkdown text={shadeExample.text} shading={shading} className={`fade-${fade}`} />
    </div>
  )
}

function SavedKey({ service, label, works }: { service: ScoringService; label: string; works: boolean }) {
  const { isTrying } = useModel(scoringKeys)
  const isSynced = useSync('shades')?.isSynced === true
  const [isAsking, setAsking] = useState(false)
  const remove = () => void scoringKeys.remove(service)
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
      <Button type="button" size="sm" variant="outline" disabled={isTrying} aria-label={`Remove the ${label} key`} onClick={() => (isSynced ? setAsking(true) : remove())}>
        Remove
      </Button>
      <Confirm open={isAsking} onOpenChange={setAsking} title={syncedWords.removeKey} message={syncedWords.removeKeyNote} verb="Remove" destructive onConfirm={remove} />
    </SettingsRow>
  )
}

function KeyField({ service, label }: { service: ScoringService; label: string }) {
  const id = useId()
  const [key, setKey] = useState('')
  const { isTrying } = useModel(scoringKeys)
  return (
    <form
      className="flex min-h-11 items-center gap-3 px-3.5 py-2 text-[13px] text-ink"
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
        className="flex-1 text-[13px]"
      />
      <Button type="submit" size="sm" disabled={key.trim() === '' || isTrying}>
        {isTrying ? 'Testing…' : 'Save'}
      </Button>
    </form>
  )
}
