/**
 * Port of UsualUI/Profile/BackUpSection.swift: Back Up… in a Bot's profile. Hermes packs the Bot
 * into one file and the browser downloads it. Shown only where the gateway can (Hermes 1.0).
 */
import { LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { describeError } from '@/gateway/errors'
import { useModel } from '@/model/observable'
import { backUpBot, botBackups, saveFile } from '@/model/bots/backups'
import { type Contact, isMainBot } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { ProfileSection } from '@/features/profile/ProfileParts'

type Outcome = { kind: 'saved'; filename: string } | { kind: 'failed'; problem: string }

export function BackUpSection({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const backups = useModel(botBackups(gateway))
  const online = gateway.linkState.kind === 'online'
  const [packing, setPacking] = useState<AbortController | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  useEffect(() => {
    if (online) void backups.check()
  }, [backups, online])
  // Closing the profile stops a backup still being made.
  useEffect(() => () => packing?.abort(), [packing])
  if (!backups.support.canBackUp) return null
  const unavailable = gateway.botEditingUnavailable
  const start = async () => {
    const controller = new AbortController()
    setOutcome(null)
    setPacking(controller)
    try {
      const { file, filename } = await backUpBot(gateway, contact, controller.signal)
      if (controller.signal.aborted) return
      saveFile(file, filename)
      setOutcome({ kind: 'saved', filename })
    } catch (error) {
      if (controller.signal.aborted) return
      setOutcome({ kind: 'failed', problem: `The backup wasn’t made. ${describeError(error)}` })
    } finally {
      setPacking((current) => (current === controller ? null : current))
    }
  }
  const footer =
    outcome?.kind === 'saved' ? (
      `Downloaded “${outcome.filename}”.`
    ) : outcome?.kind === 'failed' ? (
      <span className="text-danger">{outcome.problem}</span>
    ) : (
      (unavailable ??
      (isMainBot(contact)
        ? 'Its settings, memory, skills and routines. Hermes leaves out keys and chats.'
        : 'Its settings, memory, skills, routines and chats. Hermes leaves out keys.'))
    )
  return (
    <ProfileSection footer={<span aria-live="polite">{footer}</span>}>
      {packing ? (
        <div className="flex h-11 items-center gap-2.5 px-3.5 text-[14px] text-secondary-ink" role="status">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          <span className="flex-1">Making a backup…</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              packing.abort()
              setPacking(null)
            }}
          >
            Cancel
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="ghost"
          className="h-11 justify-start rounded-none px-3.5 font-normal"
          disabled={unavailable !== null || !online}
          aria-description={`Saves ${contact.name} to one file`}
          onClick={() => void start()}
        >
          Back Up…
        </Button>
      )}
    </ProfileSection>
  )
}
