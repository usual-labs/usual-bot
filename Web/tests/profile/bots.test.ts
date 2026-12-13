/**
 * Port of BotProfilesTests.swift, BotPictureFileTests.swift and AppModel+Bots' tests: making,
 * renaming, picturing, hiding and deleting Bots, and the running routines the sidebar shows.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BotProfiles, soul } from '@/model/bots/botProfiles'
import { middleSquare } from '@/model/bots/botPictureFile'
import { createBot, deleteBot, hideBot, removeBotPicture, renameBot, setBotPicture, showBot } from '@/model/bots/editing'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { botName } from '@/model/roster/botName'
import { newBotNote } from '@/features/profile/NewBot'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, settle, TestThread } from '../model/fakes'

const picture = 'data:image/png;base64,iVBORw0KGgo='
const made: GatewayModel[] = []
let databases = 0

afterEach(() => {
  for (const model of made.splice(0)) model.stop()
})

/** Answers `profiles.configure` the way Hermes does, keeping `ui_meta` so the next list shows it. */
function gateway(profiles = [profile('default'), profile('scout')]) {
  const rows = profiles.map((row) => ({ ...row }))
  const link = new FakeLink()
  link.answers['profiles.list'] = () => ({ profiles: rows })
  link.answers['groups.list'] = () => ({ rooms: [] })
  link.answers['client.activity'] = () => ({})
  link.answers['profiles.configure'] = (params) => {
    const row = rows.find((item) => item.name === params.name)
    if (row) row.ui_meta = { ...(row.ui_meta as object), ...(params.ui_meta as object) }
    return { applied: { ui_meta: true } }
  }
  link.answers['profiles.create'] = (params) => {
    rows.push(profile(String(params.name)))
    return { name: params.name }
  }
  link.answers['profiles.set_asset'] = () => ({ ok: true })
  link.answers['setup.runtime_check'] = () => ({ ok: false })
  link.answers['plugins.install'] = () => ({ ok: true })
  let running: unknown[] = []
  const http = fakeHTTP({
    'DELETE /api/profiles/scout': () => ({ ok: true }),
    'GET /api/cron/jobs?profile=all': () => running
  })
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http,
    cache: new OfflineCache(`bots-test-${databases++}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new TestThread(context, id, cached)
  })
  made.push(model)
  return { model, link, http, rows, setRunning: (jobs: unknown[]) => (running = jobs) }
}

async function online(model: GatewayModel, link: FakeLink) {
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(0))
}

const writes = (link: FakeLink, method: string) => link.sent.filter((call) => call.method === method).map((call) => call.params)

describe('bot profiles', () => {
  it('makes a fresh profile that shares the gateway’s sign-ins, with a SOUL that names it', async () => {
    const link = new FakeLink()
    link.answers['profiles.create'] = () => ({ name: 'job-scout' })
    const name = botName('Job Scout')
    expect(await BotProfiles.create(link, name, 'Finds roles')).toBe('job-scout')
    expect(link.sent[0]).toEqual({
      method: 'profiles.create',
      params: { name: 'job-scout', share_auth: true, soul: soul(name, 'Finds roles'), description: 'Finds roles' }
    })
    expect(soul(name, 'Finds roles')).toBe(
      '# Job Scout\n\n**Mission:** Finds roles\n\nYou are Job Scout, a persistent named agent (profile `job-scout`) on this machine.\nYou keep your own memory, skills, and conversation history across sessions.'
    )
    expect(soul(name, null).startsWith('# Job Scout\n\nYou are')).toBe(true)
  })

  it('sets a picture, then marks it a photo', async () => {
    const link = new FakeLink()
    link.answers['profiles.list'] = () => ({ profiles: [profile('scout', { ui_meta_revisions: { 'hermes-bots': 2 }, ui_meta: { 'hermes-bots': { color: '#6E7BFF' } } })] })
    link.answers['profiles.set_asset'] = () => ({ ok: true })
    link.answers['profiles.configure'] = () => ({ applied: { ui_meta: true } })
    await BotProfiles.setPicture(link, 'scout', picture)
    expect(writes(link, 'profiles.set_asset')).toEqual([{ name: 'scout', asset: 'avatar', data: picture }])
    expect(writes(link, 'profiles.configure')).toEqual([
      { name: 'scout', ui_meta: { 'hermes-bots': { color: '#6E7BFF', imageKind: 'photo' } }, ui_meta_expected_revisions: { 'hermes-bots': 2 } }
    ])
    await BotProfiles.removePicture(link, 'scout')
    expect(writes(link, 'profiles.set_asset')[1]).toEqual({ name: 'scout', asset: 'avatar', clear: true })
    expect((writes(link, 'profiles.configure')[1]!.ui_meta as Record<string, Record<string, unknown>>)['hermes-bots']!.imageKind).toBe('shape')
  })

  it('deletes over HTTP, escaping the name', async () => {
    const http = fakeHTTP({ 'DELETE /api/profiles/old%20bot': () => ({ ok: true }) })
    await BotProfiles.delete(http, 'old bot')
    expect(http.calls).toEqual(['DELETE /api/profiles/old%20bot'])
  })

  it('cuts the middle square of a picture', () => {
    expect(middleSquare(400, 300)).toEqual({ x: 50, y: 0, side: 300 })
    expect(middleSquare(301, 500)).toEqual({ x: 0, y: 99, side: 301 })
    expect(middleSquare(64, 64)).toEqual({ x: 0, y: 0, side: 64 })
  })
})

describe('making and changing Bots', () => {
  it('makes a Bot, names it and gives it its picture, and lists it at once', async () => {
    const { model, link } = gateway()
    await online(model, link)
    const bot = await createBot(model, botName('Job Scout'), '  Finds roles  ', picture)
    expect(bot).toEqual({ id: 'job-scout', canReply: false, pictureFailed: false, nameFailed: false })
    expect(writes(link, 'profiles.create')[0]).toMatchObject({ name: 'job-scout', share_auth: true, description: 'Finds roles' })
    // The name and the picture's kind in one write, after the picture is stored.
    expect(writes(link, 'profiles.configure').map((params) => (params.ui_meta as Record<string, Record<string, unknown>>)['hermes-bots'])).toEqual([{ title: 'Job Scout', imageKind: 'photo' }])
    const order = link.sent.map((call) => call.method)
    expect(order.indexOf('profiles.set_asset')).toBeLessThan(order.indexOf('profiles.configure'))
    const contact = model.contact('job-scout')!
    expect(contact).toMatchObject({ name: 'Job Scout', picture: { isPhoto: true } })
    await expect(createBot(model, botName('job scout'), null, null)).rejects.toThrow()
  })

  it('asks whether a new Bot can reply while it names it, not after', async () => {
    const { model, link } = gateway()
    await online(model, link)
    // Whether Hermes was already asked when the name's write went out. One after the other, it
    // would be asked only once the write came back.
    let askedFirst: boolean | null = null
    const configure = link.answers['profiles.configure']
    link.answers['profiles.configure'] = (params) => {
      askedFirst = link.sent.some((call) => call.method === 'setup.runtime_check')
      return configure(params)
    }
    link.answers['setup.runtime_check'] = () => ({ ok: true })
    const making = createBot(model, botName('Job Scout'), null, picture)
    expect(await making).toEqual({ id: 'job-scout', canReply: true, pictureFailed: false, nameFailed: false })
    expect(askedFirst).toBe(true)
  })

  it('says the picture didn’t save when storing it fails, and still names the Bot', async () => {
    const { model, link } = gateway()
    await online(model, link)
    link.answers['profiles.set_asset'] = () => {
      throw new Error('disk full')
    }
    const bot = await createBot(model, botName('Job Scout'), null, picture)
    expect(bot.pictureFailed).toBe(true)
    expect(writes(link, 'profiles.configure').map((params) => (params.ui_meta as Record<string, Record<string, unknown>>)['hermes-bots'])).toEqual([{ title: 'Job Scout' }])
  })

  it('says the name and picture didn’t save when the one write for both fails, though the picture is stored', async () => {
    const { model, link } = gateway()
    await online(model, link)
    link.answers['profiles.configure'] = () => {
      throw new Error('revision changed')
    }
    const bot = await createBot(model, botName('Job Scout'), null, picture)
    expect(writes(link, 'profiles.set_asset')).toHaveLength(1)
    expect(bot).toMatchObject({ pictureFailed: true, nameFailed: true })
    expect(newBotNote({ ...bot, canReply: true }, 'Job Scout')).toBe('Job Scout is ready, but its name and picture didn’t save. Set them again from its profile.')
    expect(newBotNote({ ...bot, canReply: true, pictureFailed: false }, 'Job Scout')).toBe('Job Scout is ready, but its name didn’t save. Set it again from its profile.')
  })

  it('renames a Bot everywhere, keeping its profile', async () => {
    const { model, link } = gateway()
    await online(model, link)
    await renameBot(model, model.contact('scout')!, '  Scout Two ')
    expect(writes(link, 'profiles.configure')).toEqual([{ name: 'scout', ui_meta: { 'hermes-bots': { title: 'Scout Two' } }, ui_meta_expected_revisions: { 'hermes-bots': 0 } }])
    expect(model.contact('scout')!.name).toBe('Scout Two')
    // Unchanged or blank sends nothing.
    await renameBot(model, model.contact('scout')!, 'Scout Two')
    await renameBot(model, model.contact('scout')!, '   ')
    expect(writes(link, 'profiles.configure')).toHaveLength(1)
  })

  it('sets and removes a picture', async () => {
    const { model, link } = gateway()
    await online(model, link)
    await setBotPicture(model, model.contact('scout')!, picture)
    expect(model.contact('scout')!.picture).toEqual({ revision: -1, isPhoto: true })
    await removeBotPicture(model, model.contact('scout')!)
    expect(model.contact('scout')!.picture).toBeUndefined()
    expect(writes(link, 'profiles.set_asset')).toEqual([
      { name: 'scout', asset: 'avatar', data: picture },
      { name: 'scout', asset: 'avatar', clear: true }
    ])
  })

  it('hides a Bot and shows it again', async () => {
    const { model, link } = gateway()
    await online(model, link)
    const listed = () => model.contacts.map((contact) => contact.id)
    await hideBot(model, model.contact('scout')!)
    // Its chat stays reachable; only the sidebar loses it.
    expect(listed()).toEqual(['default'])
    expect(model.hiddenBots.map((contact) => contact.id)).toEqual(['scout'])
    await showBot(model, model.hiddenBots[0]!)
    expect(listed()).toContain('scout')
    expect(model.hiddenBots).toEqual([])
    expect(writes(link, 'profiles.configure').map((params) => (params.ui_meta as Record<string, Record<string, unknown>>)['hermes-bots']!.hidden)).toEqual([true, false])
  })

  it('deletes a Bot, but never the main one', async () => {
    const { model, link, http } = gateway()
    await online(model, link)
    await deleteBot(model, model.contact('default')!)
    expect(http.calls).not.toContain('DELETE /api/profiles/default')
    await deleteBot(model, model.contact('scout')!)
    expect(http.calls).toContain('DELETE /api/profiles/scout')
    expect(model.contact('scout')).toBeNull()
  })

  it('does nothing on the gateway in the demo', async () => {
    const model = new GatewayModel({ summary: { id: 'demo', name: 'Demo', address: 'https://hermes.example.com', signedIn: true }, isDemo: true })
    const made = await createBot(model, botName('Helper'), null, null)
    expect(made.canReply).toBe(true)
    await renameBot(model, model.contact('helper')!, 'Helper Two')
    expect(model.contact('helper')!.name).toBe('Helper Two')
  })
})

describe('running routines in the sidebar', () => {
  it('reads with the roster and tells the gateway model which Bots are working', async () => {
    const { model, link, setRunning } = gateway()
    setRunning([{ profile: 'scout', live_execution: { pid: 1 } }])
    await online(model, link)
    await vi.waitFor(() => expect([...model.runningRoutineProfiles]).toEqual(['scout']))
    setRunning([])
    link.emit({ type: 'cron.changed' })
    await vi.waitFor(() => expect(model.runningRoutineProfiles.size).toBe(0))
  })

  it('forgets them when the gateway stops', async () => {
    const { model, link, setRunning } = gateway()
    setRunning([{ profile: 'scout', live_execution: {} }])
    await online(model, link)
    await vi.waitFor(() => expect(model.runningRoutineProfiles.size).toBe(1))
    model.stop()
    await settle()
    expect(model.runningRoutineProfiles.size).toBe(0)
    expect(profileFeatures(model).running.profiles.size).toBe(0)
  })
})
