/** Port of BotBackupTests.swift: backing up a Bot to one file, and restoring one as a new Bot. */
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { type GatewayHTTP, GatewayHTTPFailure } from '@/gateway/http'
import { type BackupGateway, backupFilename, backupSupport, BotBackups, downloadBackup, importBackup, suggestedBackupName } from '@/model/bots/botBackups'
import { crc32, demoBackupArchive } from '@/model/bots/demoBackupArchive'

interface Call {
  path: string
  method: string
  body: unknown
}

/** A gateway whose JSON calls `answer` takes, and whose raw calls `respond` does. */
function gatewayWith(answer: (call: Call) => unknown, respond: (path: string, init: RequestInit) => Response = () => new Response(null, { status: 404 })) {
  const calls: Call[] = []
  const http = (async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const call = { path, method: init.method ?? 'GET', body: init.body }
    calls.push(call)
    return answer(call)
  }) as GatewayHTTP
  const raw: Array<{ path: string; init: RequestInit }> = []
  const gateway: BackupGateway = {
    http,
    fetch: async (path, init) => {
      raw.push({ path, init })
      return respond(path, init)
    }
  }
  return { gateway, calls, raw }
}

const refuse = (status: number, detail: string) => {
  throw new GatewayHTTPFailure(status, `${detail} (HTTP ${status})`, { detail })
}

describe('names', () => {
  it('names the file for the Bot and today', () => {
    const date = new Date(2026, 11, 9, 10, 15)
    expect(backupFilename('Scout', date)).toBe('Scout backup 2026-12-09.tar.gz')
    expect(backupFilename('Ops/Support', date)).toBe('Ops-Support backup 2026-12-09.tar.gz')
    expect(backupFilename('  ', date)).toBe('Bot backup 2026-12-09.tar.gz')
  })

  it('gives a restored Bot its name from the file, never one in use', () => {
    expect(suggestedBackupName('Scout backup 2026-12-09.tar.gz', new Set())).toBe('Scout')
    expect(suggestedBackupName('scout-20261209-101500.tar.gz', new Set())).toBe('scout')
    expect(suggestedBackupName('job-scout.tgz', new Set())).toBe('job-scout')
    expect(suggestedBackupName('Scout backup 2026-12-09.tar.gz', new Set(['scout']))).toBe('Scout 2')
    expect(suggestedBackupName('Scout backup 2026-12-09.tar.gz', new Set(['scout', 'scout-2']))).toBe('Scout 3')
    expect(suggestedBackupName('!!!.tar.gz', new Set())).toBe('Restored Bot')
  })
})

describe('what the gateway can do', () => {
  it('shows each action only where its route answers', async () => {
    const current = gatewayWith((call) => {
      expect(call.method).toBe('POST')
      return refuse(400, 'reserved')
    })
    expect(await backupSupport(current.gateway)).toEqual({ canBackUp: true, canRestore: true })
    // 0.23.6: import is there, the download isn't.
    const older = gatewayWith((call) => (call.path === '/api/profiles/import' ? refuse(400, 'archive path is required') : refuse(404, 'Not Found')))
    expect(await backupSupport(older.gateway)).toEqual({ canBackUp: false, canRestore: true })
    const fallback = gatewayWith(() => refuse(405, 'Method Not Allowed'))
    expect(await backupSupport(fallback.gateway)).toEqual({ canBackUp: false, canRestore: false })
  })

  it('asks again later when the gateway couldn’t be asked', async () => {
    const down = gatewayWith(() => {
      throw new TypeError('Failed to fetch')
    })
    expect(await backupSupport(down.gateway)).toBe(null)
    const backups = new BotBackups(() => down.gateway, false)
    await backups.check()
    await backups.check()
    // Two probes each time: once above, then twice here, as nothing stood.
    expect(down.calls).toHaveLength(6)
    expect(backups.support).toEqual({ canBackUp: false, canRestore: false })
  })

  it('keeps an answer while the app runs, and asks once at a time', async () => {
    const current = gatewayWith(() => refuse(400, 'reserved'))
    const backups = new BotBackups(() => current.gateway, false)
    await Promise.all([backups.check(), backups.check()])
    expect(current.calls).toHaveLength(2)
    await backups.check()
    expect(current.calls).toHaveLength(2)
    expect(backups.support).toEqual({ canBackUp: true, canRestore: true })
  })

  it('counts a gateway that doesn’t answer in time as not asked', async () => {
    let answered = 0
    let asked = 0
    const slow: BackupGateway = { http: (() => (asked++, new Promise(() => undefined))) as GatewayHTTP, fetch: () => new Promise(() => undefined) }
    const backups = new BotBackups(() => slow, false, 10)
    backups.subscribe(() => answered++)
    await backups.check()
    expect(answered).toBe(0)
    expect(backups.support).toEqual({ canBackUp: false, canRestore: false })
    await backups.check()
    expect(asked).toBe(4)
  })

  it('changes nothing when it asks', async () => {
    const { gateway, calls } = gatewayWith(() => refuse(400, 'reserved'))
    await backupSupport(gateway)
    expect(calls.map((call) => call.path)).toEqual(['/api/profiles/sudo/export/download', '/api/profiles/import'])
    expect(calls[1]!.body).toEqual({ archive: '' })
  })

  it('has both in the demo, asking nothing', async () => {
    const backups = new BotBackups(() => null, true)
    await backups.check()
    expect(backups.support).toEqual({ canBackUp: true, canRestore: true })
  })
})

describe('backing up', () => {
  it('saves the download route’s file', async () => {
    const { gateway, raw } = gatewayWith(
      () => null,
      () => new Response(new Uint8Array([0x1f, 0x8b, 0x08, 0x00]), { headers: { 'content-type': 'application/gzip' } })
    )
    const file = await downloadBackup(gateway, 'job-scout')
    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([0x1f, 0x8b, 0x08, 0x00])
    expect(raw[0]!.path).toBe('/api/profiles/job-scout/export/download')
    expect(raw[0]!.init.method).toBe('POST')
  })

  it('takes a page in place of the file for a failure', async () => {
    const { gateway } = gatewayWith(
      () => null,
      () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
    )
    await expect(downloadBackup(gateway, 'scout')).rejects.toThrow('isn’t a backup')
  })

  it('keeps the gateway’s words when it refuses', async () => {
    const { gateway } = gatewayWith(
      () => null,
      () => new Response(JSON.stringify({ detail: "Profile 'scout' does not exist." }), { status: 404 })
    )
    await expect(downloadBackup(gateway, 'scout')).rejects.toThrow("Profile 'scout' does not exist. (HTTP 404)")
  })
})

describe('restoring', () => {
  it('uploads, imports under the name given, then deletes the upload', async () => {
    let form: FormData | null = null
    const { gateway, calls } = gatewayWith(
      (call) => {
        if (call.path === '/api/files' && call.method === 'GET') return { path: '/home/me', entries: [] }
        if (call.path === '/api/profiles/import') return { ok: true, name: 'scout-2' }
        return { ok: true }
      },
      (path, init) => {
        expect(path).toBe('/api/files/upload-stream')
        form = init.body as FormData
        return Response.json({ ok: true, path: '/home/me/usual-bot-restore-1.tar.gz' })
      }
    )
    const name = await importBackup(gateway, new Blob([new Uint8Array([0x1f, 0x8b])]), 'scout-2')
    expect(name).toBe('scout-2')
    const sent = form as FormData | null
    expect(sent?.get('overwrite')).toBe('false')
    expect(String(sent?.get('path'))).toMatch(/^\/home\/me\/usual-bot-restore-[0-9a-f-]{36}\.tar\.gz$/u)
    expect((sent?.get('file') as File).name).toBe('backup.tar.gz')
    expect(calls.find((call) => call.path === '/api/profiles/import')?.body).toEqual({ archive: '/home/me/usual-bot-restore-1.tar.gz', name: 'scout-2' })
    expect(calls.at(-1)).toEqual({ path: '/api/files', method: 'DELETE', body: { path: '/home/me/usual-bot-restore-1.tar.gz' } })
  })

  it('deletes the upload when Hermes refuses it', async () => {
    const { gateway, calls } = gatewayWith(
      (call) => {
        if (call.path === '/api/files' && call.method === 'GET') return { path: 'C:\\Users\\me\\' }
        if (call.path === '/api/profiles/import') return refuse(409, "Profile 'scout' already exists")
        return { ok: true }
      },
      () => Response.json({ ok: true })
    )
    await expect(importBackup(gateway, new Blob(['x']), 'scout')).rejects.toThrow('already exists')
    const deleted = calls.at(-1)!
    expect(deleted.method).toBe('DELETE')
    expect(String((deleted.body as { path: string }).path)).toMatch(/^C:\\Users\\me\\usual-bot-restore-/u)
  })
})

describe('the demo’s backup', () => {
  it('is a real gzipped tar', () => {
    const data = demoBackupArchive('scout', 'Scout')
    expect([...data.slice(0, 3)]).toEqual([0x1f, 0x8b, 0x08])
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf4_3926)
    const tar = gunzipSync(data)
    expect(tar.length % 512).toBe(0)
    expect(tar.subarray(0, 6).toString()).toBe('scout/')
    expect(tar.toString('latin1')).toContain('scout/SOUL.md')
    expect(tar.toString('utf8')).toContain('# Scout')
  })
})
