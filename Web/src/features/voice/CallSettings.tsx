/**
 * Port of UsualUI/Call/CallPanels.swift (`CallSettingsPanel`): speed for a call on the gateway's
 * own speech, the voice for GPT-Live, and the engine last. Kept between calls. The web has no
 * on-device engine, so its rows aren't here.
 */
import { Slider } from '@/components/ui/slider'
import { SettingsPicker } from '@/features/voice/SettingsParts'
import { voiceTints } from '@/features/voice/trayLook'
import { cn } from '@/lib/utils'
import { useModel } from '@/model/observable'
import type { CallSession } from '@/model/voice/callSession'
import { type CallEngineChoice, callEngines, speedLabel, spokenSpeed, voicePreferences } from '@/model/voice/callSettings'

export function CallSettings({ session, contact, phone }: { session: CallSession; contact: { id: string; tint?: string }; phone: boolean }) {
  const preferences = useModel(voicePreferences)
  const live = session.engine === 'gptLive'
  const tints = voiceTints(contact.id, contact.tint)
  const text = phone ? 'text-[17px]' : 'text-[13px]'
  const note = phone ? 'text-[15px]' : 'text-[11px]'
  return (
    <div className={cn('flex flex-col', phone ? 'gap-5 px-4 pt-2' : 'gap-2 px-3.5 pt-2 pb-3')}>
      {live && (
        <div className={cn('flex min-h-7 items-baseline justify-between gap-2', text)}>
          <span className="text-ink">Voice</span>
          <span className="text-right text-secondary-ink">{session.liveStatus ? `${session.liveStatus.voice} · ${session.liveStatus.model}` : ''}</span>
        </div>
      )}
      {live ? (
        <div className="flex flex-col gap-0.5">
          <span className={cn('text-ink', text)}>Speed</span>
          <span className={cn('text-secondary-ink', note)}>This voice sets its own pace</span>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5" style={{ '--tint-light': tints.light, '--tint-dark': tints.dark } as React.CSSProperties}>
          <div className={cn('flex justify-between text-ink', text)} aria-hidden="true">
            <span>Speed</span>
            <span className="tabular-nums">{speedLabel(preferences.speed)}</span>
          </div>
          <Slider
            aria-label="Speed"
            aria-valuetext={spokenSpeed(preferences.speed)}
            min={0.75}
            max={2}
            step={0.25}
            value={[preferences.speed]}
            onValueChange={([value]) => (preferences.speed = value!)}
            className={cn('[&_[data-slot=slider-range]]:bg-(--tint-light) dark:[&_[data-slot=slider-range]]:bg-(--tint-dark)', phone && 'min-h-11')}
          />
          <div className={cn('flex justify-between text-secondary-ink', note)} aria-hidden="true">
            <span>0.75×</span>
            <span>2×</span>
          </div>
        </div>
      )}
      <div className={phone ? 'rounded-xl bg-bubble' : '-mx-3.5 border-t border-border'}>
        <SettingsPicker
          label="Engine"
          value={preferences.engine}
          onChange={(value) => {
            preferences.engine = value as CallEngineChoice
            void session.restart()
          }}
          choices={[...callEngines]}
        />
      </div>
      <p className={cn('text-secondary-ink', note)}>{live ? 'Voice set on the gateway. OpenAI bills by the minute.' : 'Set the voice and language in Hermes. Its provider may charge you.'}</p>
    </div>
  )
}
