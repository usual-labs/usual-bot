/** Port of BotBackupTests.swift's restore through the app: a backup becomes a new Bot, listed at once. */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { restoreBot } from '@/model/bots/backups'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, TestThread } from '../model/fakes'

const made: GatewayModel[] = []
let databases = 0

afterEach(() => {
  for (const model of made.splice(0)) model.stop()
  vi.unstubAllGlobals()
})

async function online() {
  const rows = [profile('default'), profile('scout')]
  const link = new FakeLink()
  link.answers['profiles.list'] = () => ({ profiles: rows })
  link.answers['groups.list'] = () => ({ rooms: [] })
  link.answers['client.activity'] = () => ({})
  link.answers['profiles.configure'] = () => ({ applied: { ui_meta: true } })
  link.answers['setup.runtime_check'] = () => ({ ok: true })
  const http = fakeHTTP({
    'GET /api/files': () => ({ path: '/home/me' }),
    'POST /api/profiles/import': (body) => {
      rows.push(profile(String((body as { name: string }).name)))
      return { ok: true, name: (body as { name: string }).name }
    },
    'DELETE /api/files': () => ({ ok: true }),
    'GET /api/cron/jobs?profile=all': () => []
  })
  const uploads: string[] = []
  vi.stubGlobal('fetch', async (address: string) => {
    uploads.push(address)
    return Response.json({ ok: true, path: '/home/me/usual-bot-restore-1.tar.gz' })
  })
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http,
    cache: new OfflineCache(`restore-test-${databases++}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new TestThread(context, id, cached)
  })
  made.push(model)
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(0))
  return { model, link, http, uploads }
}

describe('restoring a Bot', () => {
  it('makes a new Bot from the file, names it and lists it at once', async () => {
    const { model, link, http, uploads } = await online()
    const bot = await restoreBot(model, new Blob([new Uint8Array([0x1f, 0x8b])]), ' Scout 2 ')
    expect(bot).toEqual({ id: 'scout-2', canReply: true, pictureFailed: false, nameFailed: false })
    expect(uploads).toEqual(['/api/gateways/gw/http/api/files/upload-stream'])
    expect(http.calls).toContain('POST /api/profiles/import')
    expect(http.calls.at(-1)).toBe('DELETE /api/files')
    expect(link.sent.find((call) => call.method === 'profiles.configure')?.params).toMatchObject({ name: 'scout-2', ui_meta: { 'hermes-bots': { title: 'Scout 2' } } })
    expect(model.contact('scout-2')).toMatchObject({ name: 'Scout 2' })
  })

  it('refuses a name in use before anything is sent', async () => {
    const { model, http, uploads } = await online()
    const before = http.calls.length
    await expect(restoreBot(model, new Blob(['x']), 'scout')).rejects.toThrow('already a Bot called “scout”')
    expect(http.calls).toHaveLength(before)
    expect(uploads).toEqual([])
    expect(model.contact('scout')?.name).not.toBe(undefined)
  })
})
