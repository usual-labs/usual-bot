/**
 * Port of UsualUI/Call/CallTray.swift and CallSettingsPopUp.swift.
 *
 * The call: a tray in the message box's own card, above its row, so the chat moves up by its height
 * and nothing covers it. The Bot's picture over `+`, its voice, the call's time, then settings,
 * mute and End over Send. A hearing notice or a failure is a line above the row. No transcript:
 * the call's words are in the chat. The settings are a pop-up over the box on a wide page and a
 * sheet on a phone, where a pop-up over the box would cover the chat.
 */
import { Mic, MicOff, Phone, Settings } from 'lucide-react'
import { useEffect, useState } from 'react'
import { announce } from '@/components/announce'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Reveal } from '@/components/Reveal'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { withShortcut } from '@/features/shell/keyboard'
import { useShortcut } from '@/features/shell/useShortcuts'
import { CallSettings } from '@/features/voice/CallSettings'
import { TrayButton, TrayTimer, TrayVoice } from '@/features/voice/TrayParts'
import { callFailed, trayLine } from '@/features/voice/trayLook'
import { cn } from '@/lib/utils'
import type { Contact } from '@/model/contact'
import { useModel } from '@/model/observable'
import type { CallSession } from '@/model/voice/callSession'

export function CallTray({ session, contact, phone, onEnd }: { session: CallSession; contact: Contact; phone: boolean; onEnd: () => void }) {
  useModel(session)
  const [settings, setSettings] = useState(false)
  const failed = callFailed(session)
  const muted = session.call?.muted === true && !failed
  const line = trayLine(session)
  const status = session.status(contact.name)

  useShortcut('endCall', onEnd)
  // The chosen engine can't run: the settings open, to choose another.
  useEffect(() => {
    if (session.wantsSettings) setSettings(true)
  }, [session.wantsSettings])
  const said = line?.text
  useEffect(() => {
    if (said) announce(said)
  }, [said])
  // Said when what the call is doing changes, not each time the bars move.
  useEffect(() => announce(status), [status])

  const size = 34
  const gear = <TrayButton icon={Settings} label="Call settings" look={settings ? 'selected' : 'plain'} size={size} aria-expanded={settings} onClick={phone ? () => setSettings(true) : undefined} />
  return (
    <section aria-label={`Voice call with ${contact.name}`} data-slot="call-tray" className="@container select-none">
      <Reveal>
        {line && (
          <div role="alert" className="flex flex-col items-center gap-2.5 border-b border-border px-4 py-3">
            <p className="text-center text-[13px] text-secondary-ink">{line.text}</p>
            {(line.tryAgain || line.useGateway || line.useOnDevice) && (
              <div className="flex gap-2">
                {line.tryAgain && (
                  <Button type="button" size="sm" variant="secondary" onClick={() => void session.restart()}>
                    Try Again
                  </Button>
                )}
                {line.useOnDevice && (
                  <Button type="button" size="sm" variant="secondary" aria-description="Goes on with this device’s speech" onClick={() => void session.useOnDevice()}>
                    Use On-device
                  </Button>
                )}
                {line.useGateway && (
                  <Button type="button" size="sm" variant="secondary" aria-description="Goes on with the Bot’s speech on the gateway" onClick={() => void session.useGateway()}>
                    Use Gateway
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </Reveal>
      <div className={cn('flex items-center gap-3 @max-[380px]:gap-2', phone ? 'p-1.5' : 'p-2')}>
        <span className="shrink-0 @max-[300px]:hidden">
          <AgentAvatar contact={{ ...contact, activity: 'idle' }} size={size} showsStatus={false} />
        </span>
        <div role="img" aria-label={status} className="min-w-[20px] flex-1">
          <TrayVoice session={session} contact={contact} />
        </div>
        <TrayTimer session={session} size={size} fontSize={phone ? 15 : 13} />
        <div className="flex shrink-0 items-center gap-2 @max-[380px]:gap-1.5">
          {phone ? (
            gear
          ) : (
            <Popover open={settings} onOpenChange={setSettings}>
              {/* The tooltip's own trigger is the button, so the pop-up hangs from a span around it. */}
              <PopoverTrigger asChild>
                <span className="inline-flex">{gear}</span>
              </PopoverTrigger>
              <PopoverContent side="top" align="end" alignOffset={-90} sideOffset={16} collisionPadding={8} aria-label="Call settings" className="w-[444px] max-w-[calc(100vw-16px)] rounded-[10px] bg-surface p-0 shadow-float">
                <CallSettings session={session} contact={contact} phone={false} />
              </PopoverContent>
            </Popover>
          )}
          <TrayButton
            icon={muted ? MicOff : Mic}
            label={muted ? 'Unmute' : 'Mute'}
            look={muted ? 'on' : 'plain'}
            size={size}
            disabled={failed}
            aria-pressed={muted}
            onClick={() => {
              if (session.call) session.call.muted = !session.call.muted
            }}
          />
          {/* Not Esc, which also closes menus and cancels a reply: a missed one would hang up. */}
          <TrayButton icon={Phone} label="End call" tip={withShortcut('End call', 'endCall')} look="end" size={size} onClick={onEnd} />
        </div>
      </div>
      {phone && (
        <Sheet open={settings} onOpenChange={setSettings}>
          <SheetContent side="bottom" className="rounded-t-2xl bg-pane pb-[max(16px,env(safe-area-inset-bottom))]">
            <SheetHeader className="pb-0">
              <SheetTitle className="text-center text-[17px]">Call Settings</SheetTitle>
              <SheetDescription className="sr-only">How this call sounds and where it runs</SheetDescription>
            </SheetHeader>
            <CallSettings session={session} contact={contact} phone />
          </SheetContent>
        </Sheet>
      )}
    </section>
  )
}
