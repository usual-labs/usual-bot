/**
 * Port of HermesKit/Stores/AppModel+Bots.swift's "Making and changing Bots" and
 * AppModel+Plugin.swift's `installPlugin(into:)`: the write side, on the gateway in use. Make
 * Default isn't here: it changes a Bot everywhere, and the web leaves it to the Hermes app.
 */
import { errorWords } from '@/gateway/errors'
import type { Link } from '@/gateway/link'
import { type Contact, makeContact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { installPlugin } from '@/model/plugin'
import { BotMetaWrite } from '@/model/roster/botMetaWrite'
import { type BotName, botNameProblem } from '@/model/roster/botName'
import { BotProfiles } from '@/model/bots/botProfiles'

/** The longest Bot name the app takes. The gateway has no limit of its own short of 64 KB. */
export const longestBotName = 80

/** What became of a new Bot. */
export interface NewBot {
  id: string
  /** `false` when Hermes says the Bot has no model it can reply with yet. */
  canReply: boolean
  /** The Bot was made, but its picture didn't save. */
  pictureFailed: boolean
  /** The Bot was made, but its name didn't save: the gateway shows its profile's name. */
  nameFailed: boolean
}

function link(model: GatewayModel): Link {
  const online = model.onlineLink
  if (!online) throw new Error(errorWords.notConnected)
  return online
}

function listed(model: GatewayModel) {
  model.sections.reconcile(model.contacts)
  model.sidebarChanged()
}

/**
 * Makes a Bot named `name`, with an optional description and picture (a PNG data URL from
 * `preparePicture`), and lists it at once. Throws only when the Bot wasn't made.
 */
export async function createBot(model: GatewayModel, name: BotName, about: string | null, picture: string | null): Promise<NewBot> {
  const problem = botNameProblem(name, model.takenBotNames)
  if (problem) throw new Error(problem)
  const description = about?.trim() ? about.trim() : null
  let contact = makeContact({ id: name.profile, name: name.title, preview: description ?? undefined, details: { profile: name.profile, description: description ?? undefined } })
  let canReply = true
  let pictureFailed = false
  let nameFailed = false
  if (!model.isDemo) {
    const rpc = link(model)
    const profile = await BotProfiles.create(rpc, name, description)
    contact = { ...contact, id: profile, details: { profile, description: description ?? undefined } }
    // The profile exists from here on, so nothing below undoes it: a name that didn't save shows as
    // the profile's, and the picture can be set again. Asking whether it can reply takes Hermes up
    // to 4 s (`setup.runtime_check`), so it runs beside the name and picture, which go in one write:
    // each write first lists every profile. The Mac does these one after another.
    const [look, replies] = await Promise.all([saveLook(rpc, profile, name.title, picture), BotProfiles.canReply(rpc, profile)])
    // A stored picture shows only once the same write says it's a photo.
    pictureFailed = picture !== null && !(look.stored && look.named)
    nameFailed = !look.named
    canReply = replies ?? true
    // In the background: Hermes clones the plugin for it, which can take a while.
    void installPluginInto(model, profile, rpc)
  }
  if (picture && !pictureFailed) {
    contact = { ...contact, picture: { revision: -1, isPhoto: true } }
    model.pictures.show(picture, contact.id)
  }
  listNewBot(model, contact)
  return { id: contact.id, canReply, pictureFailed, nameFailed }
}

/** Stores a new Bot's picture, if any, then names it and says the picture is a photo, in one write. */
async function saveLook(rpc: Link, profile: string, title: string, picture: string | null): Promise<{ stored: boolean; named: boolean }> {
  const stored = picture === null ? false : await BotProfiles.storePicture(rpc, profile, picture).then(
    () => true,
    () => false
  )
  const named = await BotMetaWrite.setNewBot(rpc, profile, title, stored).then(
    () => true,
    () => false
  )
  return { stored, named }
}

/** Shows a Bot just made here at once, before the gateway's next roster says so. */
export function listNewBot(model: GatewayModel, contact: Contact) {
  model.rosterHolds.add(contact)
  // Hermes lets a new profile take a renamed one's old ID; that ID is this Bot's now.
  model.renamedAgents.delete(contact.id)
  model.contacts = [...model.contacts.filter((item) => item.id !== contact.id), contact]
  // The demo has no gateway to open its chat on: it opens empty, with things to try.
  if (model.isDemo) model.thread(contact.id).showDemo({})
  listed(model)
}

/**
 * A Bot made here gets the plugin when the gateway's other Bots have this build's, as
 * `install-usual-bot.sh` gives it to every profile. With an older one there, Settings › Plugins
 * offers Update, which covers this Bot too.
 */
export async function installPluginInto(model: GatewayModel, profile: string, rpc: Link) {
  if (model.plugin.phase !== 'ready' || model.plugin.needsUpdate) return
  await installPlugin(rpc, [profile]).catch(() => undefined)
}

/** Renames a Bot everywhere it shows, in every app. Only its name changes: its profile, and so its chats, routines and settings, stay as they are. */
export async function renameBot(model: GatewayModel, contact: Contact, typed: string) {
  const name = typed.trim()
  if (name === '' || name === contact.name) return
  if (!model.isDemo) await BotMetaWrite.setTitle(link(model), profileOf(contact), name)
  model.rosterHolds.rename(contact.id, name)
  model.contacts = model.contacts.map((item) => (item.id === contact.id ? { ...item, name } : item))
  model.hiddenBots = model.hiddenBots.map((item) => (item.id === contact.id ? { ...item, name } : item))
  model.sidebarChanged()
}

/** Gives a Bot `picture` (a PNG data URL from `preparePicture`) in every app. */
export async function setBotPicture(model: GatewayModel, contact: Contact, picture: string) {
  if (!model.isDemo) await BotProfiles.setPicture(link(model), profileOf(contact), picture)
  model.pictures.show(picture, contact.id)
  setPicture(model, contact.id, { revision: -1, isPhoto: true })
}

/** Takes a Bot's picture away, so it shows its drawn face again. */
export async function removeBotPicture(model: GatewayModel, contact: Contact) {
  if (!model.isDemo) await BotProfiles.removePicture(link(model), profileOf(contact))
  model.pictures.forget(contact.id)
  setPicture(model, contact.id, undefined)
}

function setPicture(model: GatewayModel, id: string, picture: Contact['picture']) {
  model.rosterHolds.setPicture(id, picture)
  model.contacts = model.contacts.map((item) => (item.id === id ? { ...item, picture } : item))
  model.sidebarChanged()
}

/** Deletes a Bot for good, with its chats, routines, skills, memory and keys, and forgets everything this page kept about it. */
export async function deleteBot(model: GatewayModel, contact: Contact) {
  if (!model.canDeleteBot(contact)) return
  if (!model.isDemo) {
    if (!model.http || !model.onlineLink) throw new Error(errorWords.notConnected)
    await BotProfiles.delete(model.http, profileOf(contact))
  }
  model.rosterHolds.remove(contact.id)
  model.contacts = model.contacts.filter((item) => item.id !== contact.id)
  model.hiddenBots = model.hiddenBots.filter((item) => item.id !== contact.id)
  model.forgetAgent(contact.id)
}

/**
 * Takes a Bot out of the sidebar on every device, and the official app's too. It keeps working: its
 * routines run, it replies in rooms, and its chat is kept. Its notifications stop, as the push
 * plugin reads the same setting.
 */
export async function hideBot(model: GatewayModel, contact: Contact) {
  const current = model.contacts.find((item) => item.id === contact.id)
  if (!current || current.kind !== 'agent') return
  await saveHidden(model, current, true)
  model.contacts = model.contacts.filter((item) => item.id !== current.id)
  model.hiddenBots = [...model.hiddenBots.filter((item) => item.id !== current.id), current]
  if (model.visibleContactId === current.id) model.setVisibleContact(null)
  listed(model)
}

/** Puts a hidden Bot back in the sidebar, in the section it was in. */
export async function showBot(model: GatewayModel, contact: Contact) {
  const hidden = model.hiddenBots.find((item) => item.id === contact.id)
  if (!hidden) return
  await saveHidden(model, hidden, false)
  model.hiddenBots = model.hiddenBots.filter((item) => item.id !== hidden.id)
  model.contacts = [...model.contacts.filter((item) => item.id !== hidden.id), hidden]
  listed(model)
}

async function saveHidden(model: GatewayModel, contact: Contact, isHidden: boolean) {
  if (!model.isDemo) await BotMetaWrite.setHidden(link(model), profileOf(contact), isHidden)
  model.rosterHolds.setHidden(contact.id, isHidden)
}
