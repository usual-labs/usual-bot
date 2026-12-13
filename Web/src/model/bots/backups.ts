/**
 * Port of HermesKit/Stores/AppModel+Backups.swift: backing up a Bot to one file, and restoring one
 * as a new Bot, on the gateway in use (`botBackups.ts` has the routes).
 */
import { gatewayFetch } from '@/api'
import { errorWords } from '@/gateway/errors'
import { type Contact, makeContact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type BackupGateway, backupFilename, BotBackups, downloadBackup, importBackup } from '@/model/bots/botBackups'
import { BotProfiles } from '@/model/bots/botProfiles'
import { demoBackupArchive } from '@/model/bots/demoBackupArchive'
import { installPluginInto, listNewBot, type NewBot } from '@/model/bots/editing'
import { BotMetaWrite } from '@/model/roster/botMetaWrite'
import { botName, botNameProblem } from '@/model/roster/botName'

function backupGateway(model: GatewayModel): BackupGateway | null {
  const http = model.http
  if (!http || !model.onlineLink) return null
  return { http, fetch: (path, init) => gatewayFetch(model.id, path, init) }
}

const found = new WeakMap<GatewayModel, BotBackups>()

/** Whether `model`'s gateway can back up and restore, kept with it. */
export function botBackups(model: GatewayModel): BotBackups {
  let backups = found.get(model)
  if (!backups) found.set(model, (backups = new BotBackups(() => backupGateway(model), model.isDemo)))
  return backups
}

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new DOMException('Cancelled', 'AbortError'))
    })
  })

/** `contact` saved to one file, named for it and today. Changes nothing on the gateway. */
export async function backUpBot(model: GatewayModel, contact: Contact, signal?: AbortSignal): Promise<{ file: Blob; filename: string }> {
  const filename = backupFilename(contact.name, new Date())
  const profile = profileOf(contact)
  if (model.isDemo) {
    await pause(1000, signal)
    return { file: new Blob([demoBackupArchive(profile, contact.name)], { type: 'application/gzip' }), filename }
  }
  const gateway = backupGateway(model)
  if (!gateway) throw new Error(errorWords.notConnected)
  return { file: await downloadBackup(gateway, profile, signal), filename }
}

/**
 * Makes a new Bot called `typed` from a backup, and lists it at once. Never touches a Bot that's
 * there: a name in use is refused here, and Hermes refuses it too.
 */
export async function restoreBot(model: GatewayModel, archive: Blob, typed: string): Promise<NewBot> {
  const name = botName(typed)
  const problem = botNameProblem(name, model.takenBotNames)
  if (problem) throw new Error(problem)
  let contact = makeContact({ id: name.profile, name: name.title, details: { profile: name.profile } })
  let canReply = true
  if (model.isDemo) {
    await pause(1000)
  } else {
    const gateway = backupGateway(model)
    const rpc = model.onlineLink
    if (!gateway || !rpc) throw new Error(errorWords.notConnected)
    const profile = await importBackup(gateway, archive, name.profile)
    contact = makeContact({ id: profile, name: name.title, details: { profile } })
    // The Bot exists from here on, so nothing below undoes it.
    await BotMetaWrite.setTitle(rpc, profile, name.title).catch(() => undefined)
    // A backup holds no keys, so the model it names may have none here.
    canReply = (await BotProfiles.canReply(rpc, profile)) ?? true
    void installPluginInto(model, profile, rpc)
  }
  listNewBot(model, contact)
  return { id: contact.id, canReply, pictureFailed: false, nameFailed: false }
}

/** Hands a file to the browser to save, under `filename`. */
export function saveFile(file: Blob, filename: string) {
  const address = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = address
  link.download = filename
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  // After the browser has started the download.
  setTimeout(() => URL.revokeObjectURL(address), 60_000)
}
