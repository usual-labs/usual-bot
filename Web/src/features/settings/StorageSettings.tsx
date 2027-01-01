/**
 * Settings › Storage: the room Hermes takes on the gateway's computer, all of it and by Bot. A Bot opens
 * what its room goes to in place, with a way back. The main Bot does any tidying, asked in its chat.
 */
import { ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { askHermes } from '@/features/askHermes/askHermes'
import { SettingsActions, SettingsNote, SettingsRow, SettingsSection, SettingsValue } from '@/features/settings/parts'
import { fileSizeWords } from '@/lib/fileSize'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useActiveGateway } from '@/model/react'
import { type BotStorage, freeUpRequest, type GatewayStorage, storageKinds, storageProblem, storageWords, useStorage } from '@/model/storage/GatewayStorage'

export function StorageSettings() {
  const gateway = useActiveGateway()
  if (!gateway) {
    return (
      <SettingsSection title={storageWords.total}>
        <SettingsNote>You’re not connected to a gateway. Sign in from the main window.</SettingsNote>
      </SettingsSection>
    )
  }
  return <Storage key={gateway.id} gateway={gateway} />
}

function Storage({ gateway }: { gateway: GatewayModel }) {
  const storage = useStorage(gateway, profileFeatures(gateway).storage)
  const [openBot, setOpenBot] = useState<string | null>(null)
  const problem = storageProblem(gateway, storage)
  if (problem !== null || storage.phase === 'loading') {
    return (
      <SettingsSection title={storageWords.total}>
        {problem === null ? (
          <SettingsRow label={<Measuring />} />
        ) : (
          <>
            <SettingsNote role="status">{problem}</SettingsNote>
            {storage.phase === 'failed' && (
              <SettingsActions>
                <Button type="button" variant="outline" size="sm" disabled={gateway.linkState.kind !== 'online'} onClick={() => void storage.refresh()}>
                  Try Again
                </Button>
              </SettingsActions>
            )}
          </>
        )}
      </SettingsSection>
    )
  }
  const bot = storage.bots.find(({ profile }) => profile === openBot)
  return bot ? <OneBot bot={bot} back={() => setOpenBot(null)} /> : <Everything storage={storage} open={setOpenBot} />
}

function Measuring({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-baseline gap-2 text-secondary-ink', className)} role="status">
      <LoaderCircle className="size-4 animate-spin self-center" aria-hidden="true" />
      {storageWords.measuring}
    </span>
  )
}

function Everything({ storage, open }: { storage: GatewayStorage; open: (profile: string) => void }) {
  const { total, hermes, botBytes, free } = storage
  return (
    <div className="flex flex-col gap-6">
      <SettingsSection title={storageWords.total} footer={storage.measuredWords}>
        <div className="flex flex-col gap-2 px-3.5 py-3">
          {/* The total's line and baseline, there while it's still measured, so nothing moves as it comes. */}
          <div className="flex items-baseline gap-3">
            <span aria-hidden="true" className="-mr-3 w-0 text-[22px]">
              &#8203;
            </span>
            {total === null ? <Measuring className="flex-1 text-[13px]" /> : <span className="flex-1 text-[22px] font-semibold text-ink tabular-nums">{fileSizeWords(total)}</span>}
            {free !== null && <span className="text-[13px] text-secondary-ink">{fileSizeWords(free)} free</span>}
          </div>
          <span className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-selection" aria-hidden="true">
            {total !== null && total > 0 && (
              <>
                <span className="bg-[var(--usage-reused)]" style={{ width: `${(botBytes / total) * 100}%` }} />
                <span className="flex-1 bg-[var(--usage-fresh)]" />
              </>
            )}
          </span>
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-secondary-ink">
            <Key color="bg-[var(--usage-reused)]">Bots {fileSizeWords(botBytes)}</Key>
            {hermes !== null && (
              <Key color="bg-[var(--usage-fresh)]">
                {storageWords.hermes} {fileSizeWords(hermes)}
              </Key>
            )}
          </span>
        </div>
      </SettingsSection>
      <SettingsSection title={storageWords.byBot}>
        {storage.bots.map((bot) => (
          <button
            key={bot.profile}
            type="button"
            onClick={() => open(bot.profile)}
            aria-description={`Shows ${storageWords.parts.toLowerCase()}`}
            className="flex min-h-11 w-full items-center gap-3 px-3.5 py-2 text-left text-[13px] text-ink outline-none first:rounded-t-xl last:rounded-b-xl hover-fill focus-visible:bg-selection"
          >
            {bot.contact && <AgentAvatar contact={{ ...bot.contact, activity: 'idle' }} size={26} />}
            <span className="min-w-0 flex-1 truncate">{bot.name}</span>
            <span className="text-[13px] text-secondary-ink tabular-nums">{fileSizeWords(bot.bytes)}</span>
            <ChevronRight className="size-3.5 text-secondary-ink" aria-hidden="true" />
          </button>
        ))}
      </SettingsSection>
      <SettingsSection title={storageWords.shared}>
        <SettingsRow
          label={
            <span className="flex flex-col gap-0.5">
              {storageWords.hermes}
              <span className="text-[12px] leading-snug text-secondary-ink">{storageWords.hermesNote}</span>
            </span>
          }
        >
          <span className="text-secondary-ink tabular-nums">{hermes === null ? storageWords.measuring : fileSizeWords(hermes)}</span>
        </SettingsRow>
        <SettingsActions>
          <Button type="button" variant="outline" size="sm" onClick={() => askHermes({ message: freeUpRequest })}>
            {storageWords.freeUp}
          </Button>
        </SettingsActions>
      </SettingsSection>
    </div>
  )
}

function Key({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className={`size-2 rounded-[2px] ${color}`} />
      <span>{children}</span>
    </span>
  )
}

function OneBot({ bot, back }: { bot: BotStorage; back: () => void }) {
  // The button that opened it is gone: the way back has the keys.
  useEffect(() => document.getElementById('storage-back')?.focus(), [])
  return (
    <div className="flex flex-col gap-4">
      <Button id="storage-back" type="button" variant="ghost" size="sm" className="self-start" onClick={back}>
        <ChevronLeft aria-hidden="true" />
        All Bots
      </Button>
      <div className="flex items-center gap-2.5 px-1">
        {bot.contact && <AgentAvatar contact={{ ...bot.contact, activity: 'idle' }} size={32} />}
        <h3 className="min-w-0 flex-1 truncate text-[17px] font-semibold text-ink">{bot.name}</h3>
        <span className="text-[15px] text-secondary-ink tabular-nums">{fileSizeWords(bot.bytes)}</span>
      </div>
      <SettingsSection title={storageWords.parts}>
        {bot.parts.map(({ kind, bytes }) => (
          <SettingsValue key={kind} label={storageKinds[kind]}>
            {fileSizeWords(bytes)}
          </SettingsValue>
        ))}
        {bot.parts.length === 0 && <SettingsNote>Nothing yet.</SettingsNote>}
      </SettingsSection>
    </div>
  )
}
