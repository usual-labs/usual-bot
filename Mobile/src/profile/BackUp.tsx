/** Back Up on a Bot's profile: Hermes packs the Bot into one file, and iOS's share sheet says where it goes. Shown only where the gateway can (Hermes 1.0). */
import { Directory, File, Paths } from 'expo-file-system'
import { useEffect, useRef, useState } from 'react'
import { Share } from 'react-native'
import { readJSON } from '@/gateway/apiFailure'
import { describeError } from '@/gateway/errors'
import { backupFilename, isGzip } from '@/model/bots/botBackups'
import { botBackups } from '@/model/bots/backups'
import { demoBackupArchive } from '@/model/bots/demoBackupArchive'
import { type Contact, isMainBot, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { stopwatch, watch } from '@/model/watch/watch'
import { RowButton } from '../kit/more'
import { Foot, Group, Row } from '../kit/rows'
import { gatewayFetch } from '../phone/api'
import { isOnline } from './useBot'

/** Its bytes. The web's own (`downloadBackup`) reads a page's `Blob`, whose bytes the phone's doesn't give. */
async function archive(gateway: GatewayModel, contact: Contact, signal: AbortSignal): Promise<Uint8Array> {
  const profile = profileOf(contact)
  if (gateway.isDemo) return demoBackupArchive(profile, contact.name)
  const response = await gatewayFetch(gateway.id, `/api/profiles/${encodeURIComponent(profile)}/export/download`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal })
  if (!response.ok) await readJSON(response)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!isGzip(bytes)) throw new Error('The gateway sent something that isn’t a backup.')
  return bytes
}

/** In a folder emptied each time: a backup is the whole Bot, and mustn't pile up here. */
function keep(bytes: Uint8Array, name: string): string {
  const folder = new Directory(Paths.cache, 'backups')
  if (folder.exists) folder.delete()
  folder.create()
  const file = new File(folder, name)
  file.create()
  file.write(bytes)
  return file.uri
}

export function BackUp({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const backups = useModel(botBackups(gateway))
  const online = isOnline(gateway)
  const [isPacking, setPacking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const current = useRef<AbortController | null>(null)
  useEffect(() => {
    if (online) void backups.check()
  }, [backups, online])
  // Closing the profile stops one still being made.
  useEffect(() => () => current.current?.abort(), [])
  if (!backups.support.canBackUp) return null
  const unavailable = gateway.botEditingUnavailable
  const stop = () => {
    current.current?.abort()
    current.current = null
    setPacking(false)
  }
  const start = async () => {
    const controller = new AbortController()
    current.current = controller
    setProblem(null)
    setPacking(true)
    const ms = stopwatch()
    try {
      const bytes = await archive(gateway, contact, controller.signal)
      if (controller.signal.aborted) return
      const url = keep(bytes, backupFilename(contact.name, new Date()))
      setPacking(false)
      watch('backup.made', { kb: Math.round(bytes.length / 1024), ms: ms() })
      const { action } = await Share.share({ url })
      watch('backup.shared', { action })
    } catch (error) {
      if (controller.signal.aborted) return
      watch('problem.backup', { ms: ms() })
      setPacking(false)
      setProblem(`The backup wasn’t made. ${describeError(error)}`)
    }
  }
  const about = unavailable ?? (isMainBot(contact) ? 'Its settings, memory, skills, routines and artifacts. Hermes leaves out keys and chats.' : 'Its settings, memory, skills, routines, artifacts and chats. Hermes leaves out keys.')
  return (
    <Group footer={problem ? <Foot tone="danger">{problem}</Foot> : about}>
      {isPacking ? (
        <Row label="Making a backup…" isBusy trailing={<RowButton title="Cancel" onPress={stop} />} />
      ) : (
        <Row label="Back Up" onPress={() => void start()} disabled={unavailable !== null || !online} hint={`Saves ${contact.name} to one file`} />
      )}
    </Group>
  )
}
