/** What a Mac is told, going back from a stopped version, and the page's Mac side (`src/mac.js`). */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import service from '../src/index.js'
import { versionsPage } from '../src/versions.js'
import { database } from './database.mjs'

const origin = 'https://updates.example.com'
const noon = Date.parse('2026-12-28T12:00:00Z')

function set(versions = ['0.24.0', '0.24.1', '0.9.0']) {
  const DB = database()
  const publish = (version, index = 0, table = 'mac') =>
    DB.prepare(`INSERT INTO ${table} (version, url, words, made_from, at) VALUES (?, ?, ?, ?, ?)`).bind(version, `https://hermes.example.com/${version}.zip`, `Words of ${version}`, 'b2', noon + index * 1000).run()
  versions.forEach((version, index) => publish(version, index))
  const env = { DB, COUNTS: { limit: async () => ({ success: true }) }, ASSETS: { fetch: async () => new Response(null, { status: 404 }) } }
  const ask = async (path) => {
    const later = []
    const answer = await service.fetch(new Request(origin + path), env, { waitUntil: (work) => later.push(work) })
    await Promise.all(later)
    return answer
  }
  const offered = async (version, channel = '') => {
    const answer = await ask(`/mac?version=${version}${channel && `&channel=${channel}`}`)
    return answer.status === 204 ? null : (await answer.json()).name
  }
  const press = (what, id, app = 'mac') => versionsPage(new Request(`${origin}/versions/${what}`, { method: 'POST', headers: { origin }, body: new URLSearchParams({ app, id }) }), env, async () => true)
  const look = async () => (await versionsPage(new Request(`${origin}/versions?app=mac`), env, async () => true)).text()
  return { env, publish, ask, offered, press, look }
}

describe('what a Mac gets', () => {
  it('is the newest by number, not by when it was published', async () => {
    const { ask, offered } = set()
    assert.deepEqual(await (await ask('/mac?version=0.24.0')).json(), { url: 'https://hermes.example.com/0.24.1.zip', name: '0.24.1', notes: 'Words of 0.24.1', pub_date: '2026-12-28T12:00:01Z' })
    assert.equal(await offered('0.9.0'), '0.24.1')
    assert.equal(await offered('0.24.1'), null)
  })

  it('is the version before once the newest is stopped, and the newest again when it’s offered again', async () => {
    const { offered, press } = set()
    assert.equal((await press('stop', '0.24.1')).status, 303)
    assert.equal(await offered('0.24.1'), '0.24.0')
    assert.equal(await offered('0.24.0'), null)
    assert.equal(await offered('0.9.0'), '0.24.0')
    await press('offer', '0.24.1')
    assert.equal(await offered('0.24.0'), '0.24.1')
  })

  it('goes past two stopped versions, and stays when there’s nothing before', async () => {
    const { offered, press, publish } = set(['0.24.0', '0.24.1'])
    await press('stop', '0.24.1')
    await publish('0.24.2')
    assert.equal(await offered('0.24.1'), '0.24.2')
    await press('stop', '0.24.2')
    assert.equal(await offered('0.24.2'), '0.24.0')
    const only = set(['0.24.0'])
    await only.press('stop', '0.24.0')
    assert.equal(await only.offered('0.24.0'), null)
  })

  it('is nothing for a version that isn’t published yet: trying one doesn’t take it away', async () => {
    assert.equal(await set().offered('0.25.0'), null)
    assert.equal(await set([]).offered('0.25.0'), null)
  })

  it('is found by its number, unless it was stopped meanwhile', async () => {
    const { ask, press } = set()
    assert.equal((await (await ask('/mac/0.24.1')).json()).url, 'https://hermes.example.com/0.24.1.zip')
    await press('stop', '0.24.1')
    assert.equal((await ask('/mac/0.24.1')).status, 404)
    for (const path of ['/mac', '/mac/', '/mac?version=new', '/mac/0.24', '/mac?version=0.24.1.zip']) assert.equal((await ask(path)).status, 400, path)
  })
})

describe('a beta for the Mac', () => {
  const withBetas = async () => {
    const all = set(['0.24.0', '0.24.1'])
    for (const version of ['0.25.0', '0.25.1']) await all.publish(version, 5, 'mac_betas')
    return all
  }

  it('goes only to a Mac that asks, and stays on one that stopped asking', async () => {
    const { offered, ask } = await withBetas()
    assert.equal(await offered('0.24.1', 'beta'), '0.25.1')
    assert.equal(await offered('0.24.1'), null)
    assert.equal(await offered('0.24.0', 'other'), '0.24.1')
    assert.equal(await offered('0.25.1'), null)
    // The updater asks for it by number.
    assert.equal((await ask('/mac/0.25.1')).status, 200)
  })

  it('goes back to what everyone has when it’s stopped, asked for or not', async () => {
    const { env, offered, press, ask } = await withBetas()
    assert.equal((await press('stop', '0.25.1')).status, 303)
    assert.deepEqual([await offered('0.25.1', 'beta'), await offered('0.25.1')], ['0.24.1', '0.24.1'])
    assert.equal(await offered('0.24.1', 'beta'), null)
    await press('offer', '0.25.1')
    assert.equal(await offered('0.24.1', 'beta'), '0.25.1')
    await ask('/mac?version=0.25.1&count=1&channel=beta')
    assert.deepEqual(env.DB.rows('counts').map(({ version }) => version), ['0.25.1'])
  })

  it('gives way to a newer version for everyone', async () => {
    const { offered, publish, look } = await withBetas()
    assert.match(await look(), /Beta<\/p><h2>Words of 0\.25\.1[\s\S]*Live<\/p><h2>Words of 0\.24\.1/)
    await publish('0.26.0', 9)
    assert.deepEqual([await offered('0.25.1', 'beta'), await offered('0.25.1')], ['0.26.0', '0.26.0'])
    assert.doesNotMatch(await look(), /Beta<\/p><h2>/)
  })

  it('is missing without its table, and everyone else still gets updates', async () => {
    const { env, offered } = set(['0.24.0', '0.24.1'])
    await env.DB.prepare('DROP TABLE mac_betas').run()
    assert.deepEqual([await offered('0.24.0'), await offered('0.24.0', 'beta')], ['0.24.1', '0.24.1'])
  })
})

describe('the Mac’s page', () => {
  it('counts Macs apart from iPhones, once a day', async () => {
    const { env, ask, look } = set()
    for (const path of ['/mac?version=0.24.1&count=1', '/mac?version=0.24.0&count=1', '/mac?version=0.24.1&count=1&was=0.24.0', '/mac?version=0.24.1', '/mac?version=9.9.9&count=1']) await ask(path)
    assert.deepEqual(env.DB.rows('counts').map(({ app, version, apps }) => [app, version, apps]), [['mac', '0.24.0', 0], ['mac', '0.24.1', 2], ['mac', 'other', 1]])
    assert.match(await look(), /<dd class="">3<small>Macs<\/small>/)
  })

  it('stops a version, says where Macs go, and offers it again', async () => {
    const { press, look } = set()
    assert.match(await look(), /Macs that have it download 0\.24\.0/)
    await press('stop', '0.24.1')
    const stopped = await look()
    assert.match(stopped, /Stopped \d/)
    assert.match(stopped, /<small>0\.24\.0<\/small>.*?<p class="tag live">/s)
    assert.match(stopped, /action="\/versions\/offer".*Offer Again/s)
    assert.equal((await press('stop', '0.24.0')).status, 409)
    // A phone's version has no such way.
    assert.equal((await press('offer', '0.24.1', 'iphone')).status, 404)
  })

  it('says so while nothing is published', async () => assert.match(await set([]).look(), /Nothing is published yet/))
})
