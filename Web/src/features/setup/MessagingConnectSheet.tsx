/**
 * Port of UsualUI/Settings/MessagingConnectSheet.swift: connect Telegram or WhatsApp with Hermes's
 * own steps, a link or code to open on the phone, then Connect, which saves it and restarts Hermes
 * after you say yes. Telegram can take a token from @BotFather instead, in a masked field; it goes
 * to Hermes and nowhere else. A Hermes that starts the bot itself shows Connecting… until it's up,
 * so that way doesn't ask.
 *
 * The web draws no QR codes yet: that needs a package (`qrcode`, which Hermes's own web app uses).
 * Telegram's link opens without one; WhatsApp links only by scanning, so the page doesn't offer it
 * here until then (`drawsQRCodes`).
 */
import { ExternalLink, LoaderCircle } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { CopyButton } from '@/components/CopyButton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { UnencryptedConsent } from '@/features/profile/ProfileParts'
import { type SheetAction, SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { Confirm } from '@/features/setup/Confirm'
import { openPage } from '@/features/setup/ModelSettingsParts'
import type { MessagingApps } from '@/model/messaging/messagingApps'
import { type MessagingRestart, restartWords } from '@/model/messaging/messagingPlatform'
import { MessagingSetup, type SetupPlatform, type SetupStep, telegramIds, type WhatsAppNumber } from '@/model/messaging/messagingSetup'
import { useModel } from '@/model/observable'

/** Whether the web can show a code to scan. WhatsApp needs one. */
export const drawsQRCodes = false

type Way = 'newBot' | 'token'

export function MessagingConnectSheet({
  apps,
  platform,
  online,
  isUnencrypted,
  close
}: {
  apps: MessagingApps
  platform: SetupPlatform
  online: boolean
  /** The token would cross the network unencrypted, so it needs your say-so. */
  isUnencrypted: boolean
  close: () => void
}) {
  useModel(apps)
  const [setup, setSetup] = useState<MessagingSetup | null>(null)
  useModel(setup)
  const [way, setWay] = useState<Way>('newBot')
  const [number, setNumber] = useState<WhatsAppNumber>('bot')
  const [userIds, setUserIds] = useState('')
  const [token, setToken] = useState('')
  const [allowsUnencrypted, setAllowsUnencrypted] = useState(false)
  const [confirmsRestart, setConfirmsRestart] = useState(false)
  const [saving, setSaving] = useState(false)
  const [tokenOutcome, setTokenOutcome] = useState<MessagingRestart | null>(null)
  const name = platform === 'telegram' ? 'Telegram' : 'WhatsApp'
  const ids = telegramIds(userIds)
  const step = setup?.step ?? null

  // Closing drops the setup on Hermes's side, unless it's done or being saved.
  useEffect(() => () => setup?.cancel(), [setup])
  // The bot's maker may message it: their ID, once Telegram says who that was.
  useEffect(() => {
    if (step?.kind === 'linked' && step.ownerId) setUserIds((typed) => typed || step.ownerId || '')
  }, [step])

  const isDone = tokenOutcome !== null || step?.kind === 'done'

  const start = () => {
    const next = new MessagingSetup(platform, number, apps.call, () => apps.refresh())
    setSetup(next)
    void next.start()
  }

  const saveToken = () => {
    setSaving(true)
    void apps.connectTelegram(token, ids).then((outcome) => {
      setTokenOutcome(outcome)
      if (outcome) setToken('')
      setSaving(false)
    })
  }

  let action: SheetAction | null = null
  if (isDone) action = { title: 'Done', perform: close }
  else if (way === 'token') {
    const ready = token.trim() !== '' && ids.length > 0 && (!isUnencrypted || allowsUnencrypted)
    action = { title: 'Connect', enabled: ready && online && !saving, perform: saveToken }
  } else if (!setup) action = { title: platform === 'telegram' ? 'Get Link' : 'Show Code', enabled: online, perform: start }
  else if (step?.kind === 'linked') {
    action = { title: 'Connect', enabled: (platform === 'whatsapp' || ids.length > 0) && online, perform: () => setConfirmsRestart(true) }
  }

  return (
    <SheetForm title={`Connect ${name}`} cancel={isDone ? null : close} action={action} busy={saving ? 'Connecting…' : null}>
      {platform === 'telegram' && (setup === null || way === 'token') && (
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={way}
          disabled={tokenOutcome !== null}
          onValueChange={(value) => value && setWay(value as Way)}
          aria-label="How"
          className="w-full"
        >
          <ToggleGroupItem value="newBot" className="flex-1">
            New bot
          </ToggleGroupItem>
          <ToggleGroupItem value="token" className="flex-1">
            Bot token
          </ToggleGroupItem>
        </ToggleGroup>
      )}
      {way === 'token' ? (
        tokenOutcome ? (
          <Outcome apps={apps} platform={platform} name={name} outcome={tokenOutcome} online={online} retry={() => setTokenOutcome(null)} />
        ) : (
          <TokenForm token={token} setToken={setToken} userIds={userIds} setUserIds={setUserIds} isUnencrypted={isUnencrypted} allows={allowsUnencrypted} setAllows={setAllowsUnencrypted} />
        )
      ) : setup && step ? (
        <Steps setup={setup} step={step} apps={apps} platform={platform} name={name} online={online} userIds={userIds} setUserIds={setUserIds} />
      ) : platform === 'whatsapp' ? (
        <NumberChoice number={number} setNumber={setNumber} />
      ) : (
        <p className="text-[14px] text-ink">Telegram makes a new bot for Hermes. You open a link and tap Start.</p>
      )}
      {apps.problem && way === 'token' && (
        <p className="text-[13px] text-danger select-text" role="alert">
          {apps.problem}
        </p>
      )}
      <Confirm
        open={confirmsRestart}
        title={`Connect ${name}?`}
        message="Hermes restarts to start it."
        action="Connect"
        onConfirm={() => void setup?.connect(ids)}
        onClose={() => setConfirmsRestart(false)}
      />
    </SheetForm>
  )
}

function Steps({
  setup,
  step,
  apps,
  platform,
  name,
  online,
  userIds,
  setUserIds
}: {
  setup: MessagingSetup
  step: SetupStep
  apps: MessagingApps
  platform: SetupPlatform
  name: string
  online: boolean
  userIds: string
  setUserIds: (text: string) => void
}) {
  switch (step.kind) {
    case 'starting':
      return <Progress text="Asking Hermes…" />
    case 'waiting':
      return (
        <SheetSection
          footer={platform === 'telegram' ? 'Open the link, here or on your phone, then tap Start in Telegram.' : 'In WhatsApp, open Settings › Linked Devices › Link a Device, and scan it.'}
        >
          {step.link ? (
            <div className="flex flex-col gap-2">
              <p className="rounded-lg bg-code-fill px-2.5 py-1.5 font-mono text-[13px] text-ink select-text [overflow-wrap:anywhere]">{step.link}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => openPage(step.link ?? '')}>
                  <ExternalLink aria-hidden="true" />
                  Open in Telegram
                </Button>
                <CopyButton text={step.link} label="Copy Link" accessibleLabel="Copy the link" />
              </div>
            </div>
          ) : (
            <p className="text-[14px] text-secondary-ink">Usual Bot can’t show the code to scan here yet. Connect {name} in Hermes instead.</p>
          )}
          <Progress text={`Waiting for ${name}…`} />
        </SheetSection>
      )
    case 'linked':
      return (
        <SheetSection footer={platform === 'telegram' ? 'Only these IDs can message it. Others ask, and you approve them here.' : 'Connect saves it, and Hermes restarts.'}>
          <p className="text-[14px] text-ink">{step.name ? `Linked: ${step.name}` : 'Linked.'}</p>
          {platform === 'telegram' && <UserIdsField value={userIds} set={setUserIds} />}
        </SheetSection>
      )
    case 'connecting':
      return <Progress text="Connecting…" />
    case 'done':
      return <Outcome apps={apps} platform={platform} name={name} outcome={step.outcome} online={online} />
    case 'failed':
      return (
        <SheetSection>
          <p className="text-[14px] text-ink select-text" role="alert">
            {step.message}
          </p>
          <div>
            <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => void setup.start()}>
              Start Again
            </Button>
          </div>
        </SheetSection>
      )
  }
}

/** What happened, kept current by the list: Hermes may connect it after the sheet said it would wait for a restart, or say why a live start failed. */
function Outcome({
  apps,
  platform,
  name,
  outcome,
  online,
  retry
}: {
  apps: MessagingApps
  platform: SetupPlatform
  name: string
  outcome: MessagingRestart
  online: boolean
  /** The token way's Try Again. */
  retry?: () => void
}) {
  const listed = apps.platform(platform)
  const status = listed ? apps.status(listed) : null
  if (status?.kind === 'connected') return <p className="text-[14px] text-ink" role="status">{`${name} is connected.`}</p>
  if (outcome.kind === 'connecting' && status?.kind === 'failing') {
    return (
      <SheetSection>
        <p className="text-[14px] text-ink select-text" role="alert">{`${name} didn’t connect: ${status.detail}`}</p>
        {retry && (
          <div>
            <Button type="button" variant="outline" size="sm" disabled={!online} onClick={retry}>
              Try Again
            </Button>
          </div>
        )}
      </SheetSection>
    )
  }
  if (outcome.kind === 'connecting') return <Progress text="Connecting…" />
  return (
    <p className="text-[14px] text-ink" role="status">
      {restartWords(outcome, name)}
    </p>
  )
}

function TokenForm({
  token,
  setToken,
  userIds,
  setUserIds,
  isUnencrypted,
  allows,
  setAllows
}: {
  token: string
  setToken: (text: string) => void
  userIds: string
  setUserIds: (text: string) => void
  isUnencrypted: boolean
  allows: boolean
  setAllows: (allowed: boolean) => void
}) {
  const id = useId()
  return (
    <>
      <SheetSection footer="Get a token from @BotFather in Telegram. Only these IDs can message the bot.">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id}>Bot token</Label>
          <Input id={id} type="password" autoComplete="off" spellCheck={false} value={token} onChange={(event) => setToken(event.target.value)} />
        </div>
        <UserIdsField value={userIds} set={setUserIds} />
      </SheetSection>
      {isUnencrypted && <UnencryptedConsent allowed={allows} onChange={setAllows} />}
    </>
  )
}

function UserIdsField({ value, set }: { value: string; set: (text: string) => void }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Your Telegram user ID</Label>
      <Input id={id} inputMode="numeric" autoComplete="off" placeholder="123456789" value={value} onChange={(event) => set(event.target.value)} />
    </div>
  )
}

function NumberChoice({ number, setNumber }: { number: WhatsAppNumber; setNumber: (number: WhatsAppNumber) => void }) {
  const titleId = useId()
  const separate = useId()
  const own = useId()
  return (
    <SheetSection title={<span id={titleId}>Which number answers?</span>} footer="With your own number, you message yourself to reach Hermes.">
      <RadioGroup aria-labelledby={titleId} value={number} onValueChange={(value) => setNumber(value as WhatsAppNumber)}>
        <div className="flex items-center gap-2">
          <RadioGroupItem id={separate} value="bot" />
          <Label htmlFor={separate} className="font-normal">
            A separate number
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem id={own} value="self-chat" />
          <Label htmlFor={own} className="font-normal">
            My own number
          </Label>
        </div>
      </RadioGroup>
    </SheetSection>
  )
}

function Progress({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 text-[14px] text-secondary-ink" role="status">
      <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
      {text}
    </p>
  )
}
