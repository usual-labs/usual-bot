import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, mock } from 'node:test'
import { bundledFrom } from '../src/bundled.js'
import { glanceFrom, waitingItems, widgetGlance } from '../src/mac/glance.js'
import { HelperLines } from '../src/mac/helperLines.js'
import { HoldTimer } from '../src/mac/holdTimer.js'
import { LinkQueue, openedLink, takeIncoming } from '../src/mac/incoming.js'
import { RunsFile } from '../src/trials/runsFile.js'

describe('the helper’s lines', () => {
  it('are read whole, however they arrive', () => {
    const lines = new HelperLines()
    assert.deepEqual(lines.add('{"event":"re'), [])
    assert.deepEqual(lines.add('ady","ms":3}\nnot json\n[1]\n{"id":1'), [{ event: 'ready', ms: 3 }])
    assert.deepEqual(lines.add(',"ok":true}\n'), [{ id: 1, ok: true }])
  })
})

describe('a held key', () => {
  const steps = (run: (timer: HoldTimer, tick: (ms: number) => void) => void) => {
    const heard: string[] = []
    mock.timers.enable({ apis: ['setTimeout'] })
    try {
      run(new HoldTimer((step) => heard.push(step)), (ms) => mock.timers.tick(ms))
    } finally {
      mock.timers.reset()
    }
    return heard
  }
  it('talks once it’s held a moment, and sends when it’s let go', () => {
    assert.deepEqual(
      steps((timer, tick) => {
        timer.down('fn', false)
        tick(200)
        timer.up()
      }),
      ['begin', 'release']
    )
  })
  it('is only a key when it’s tapped, or part of a shortcut', () => {
    assert.deepEqual(
      steps((timer, tick) => {
        timer.down('rightOption', false)
        tick(300)
        timer.up()
        timer.down('rightOption', false)
        tick(100)
        timer.other()
        tick(1000)
        timer.up()
      }),
      []
    )
  })
  it('cancels when another key comes while it talks, once', () => {
    assert.deepEqual(
      steps((timer, tick) => {
        timer.down('rightCommand', false)
        tick(200)
        timer.other()
        timer.other()
        timer.up()
      }),
      ['begin', 'cancel']
    )
  })
  it('stays off while a password field has the keyboard', () => {
    assert.deepEqual(
      steps((timer, tick) => {
        timer.down('fn', true)
        tick(1000)
        timer.up()
      }),
      []
    )
  })
})

describe('the menu bar item’s rows', () => {
  const row = { id: 'ask/1', path: '/g/a/c/b', name: 'Forge', title: 'Forge wants to run a command', detail: 'git push', action: 'approve' }
  const waiting = (rows: unknown[]) => glanceFrom({ signedIn: true, online: true, waiting: rows, working: [] })
  it('are what waits, eight at most', () => {
    assert.deepEqual(waitingItems(glanceFrom(null), false), [])
    assert.deepEqual(waitingItems(waiting([]), false), [])
    assert.deepEqual(waitingItems(waiting([row]), false), [{ kind: 'header', label: 'Waiting on you' }, { kind: 'row', row }])
    assert.deepEqual(waitingItems(waiting(Array(12).fill(row)), false).at(-1), { kind: 'more', label: '4 More in Quick Message' })
  })
  it('stay hidden while the app is locked', () => {
    assert.deepEqual(waitingItems(waiting([row]), true), [{ kind: 'unlock', label: 'Unlock to See What’s Waiting' }])
  })
  it('take only the page’s own addresses, and answer only what has an id', () => {
    assert.deepEqual(waiting([{ ...row, path: '//hermes.example.com' }, { ...row, path: 'https://hermes.example.com' }]).waiting, [])
    assert.equal(waiting([{ ...row, id: undefined }]).waiting[0]?.action, 'open')
    assert.equal(waiting([{ ...row, action: 'delete' }]).waiting[0]?.action, 'open')
  })
  it('leave what a Bot wants to run out of the widget’s file', () => {
    assert.deepEqual(widgetGlance(waiting([row])).waiting, [{ path: '/g/a/c/b', name: 'Forge', title: 'Forge wants to run a command' }])
  })
})

describe('what the extensions left', () => {
  const folder = () => mkdtempSync(join(tmpdir(), 'usual-bot-incoming-'))
  const leave = (root: string, name: string, item: unknown, files: Record<string, string> = {}) => {
    mkdirSync(join(root, name))
    for (const [file, text] of Object.entries(files)) writeFileSync(join(root, name, file), text)
    writeFileSync(join(root, name, 'item.json'), typeof item === 'string' ? item : JSON.stringify(item))
  }
  it('is taken once, with its files', () => {
    const root = folder()
    try {
      leave(root, 'one', { from: 'share', text: 'Read this', files: ['a.txt'] }, { 'a.txt': 'hello' })
      const [item] = takeIncoming(root)
      assert.equal(item?.text, 'Read this')
      assert.equal(new TextDecoder().decode(item?.files[0]?.data), 'hello')
      assert.equal(item?.bot, null)
      assert.deepEqual(takeIncoming(root), [])
      assert.ok(!existsSync(join(root, 'one')))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
  it('is left while it’s being written, and dropped when it’s old, broken or reaches outside', () => {
    const root = folder()
    try {
      mkdirSync(join(root, 'writing'))
      leave(root, 'broken', '{')
      leave(root, 'outside', { from: 'share', text: 'x', files: ['../../secret', '.hidden'] })
      leave(root, 'old', { from: 'shortcut', text: 'late', bot: 'Forge' })
      utimesSync(join(root, 'old', 'item.json'), 1, 1)
      assert.deepEqual(takeIncoming(root), [{ from: 'share', text: 'x', files: [], bot: null }])
      assert.ok(existsSync(join(root, 'writing')))
      assert.ok(!existsSync(join(root, 'old')))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
    assert.deepEqual(takeIncoming('/nowhere/at/all'), [])
  })
})

describe('what packaging wrote into the app', () => {
  it('is checked, and nothing without it', () => {
    assert.deepEqual(bundledFrom(null), { group: null, feed: null, demo: false })
    assert.deepEqual(bundledFrom('{"group":"ABCDE12345.usualbotdesktop","feed":"https://hermes.example.com/feed.json","demo":true}'), {
      group: 'ABCDE12345.usualbotdesktop',
      feed: 'https://hermes.example.com/feed.json',
      demo: true
    })
    assert.deepEqual(bundledFrom('{"group":"../x","feed":"http://hermes.example.com/feed.json"}'), { group: null, feed: null, demo: false })
    assert.equal(bundledFrom('{"feed":"http://127.0.0.1:8791/feed.json"}').feed, 'http://127.0.0.1:8791/feed.json')
  })
})

describe('the trials’ file', () => {
  it('keeps a list, and never something else over it', () => {
    const root = mkdtempSync(join(tmpdir(), 'usual-bot-runs-'))
    try {
      const file = new RunsFile(join(root, 'in', 'trials.json'))
      assert.equal(file.read(), null)
      assert.ok(file.write('[{"key":"a"}]'))
      assert.ok(!file.write('{"not":"a list"}'))
      assert.ok(!file.write('[1'))
      assert.ok(!file.write(3))
      assert.equal(file.read(), '[{"key":"a"}]')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('a link to the app', () => {
  it('shows a chat, has it look, or goes to the page, and nothing else', () => {
    assert.deepEqual(openedLink('usualbotdesktop://open/g/home/c/juno'), { kind: 'open', path: '/g/home/c/juno' })
    assert.deepEqual(openedLink('usualbotdesktop://open/g/home/r/planning'), { kind: 'open', path: '/g/home/r/planning' })
    assert.deepEqual(openedLink('usualbotdesktop://open/settings/connection'), { kind: 'open', path: '/' })
    assert.deepEqual(openedLink('usualbotdesktop://look'), { kind: 'look' })
    assert.deepEqual(openedLink('usualbot://new'), { kind: 'new' })
    for (const link of ['usualbot://chat/juno?text=Hello', 'usualbotdesktop://waiting', 'usualbot://setup?address=https%3A%2F%2Fhermes.example.com']) assert.deepEqual(openedLink(link), { kind: 'page', link })
    for (const link of ['usualbot://look', 'usualbot://open/g/home/c/juno', 'usualbotdesktop://elsewhere', 'https://hermes.example.com/g/home/c/juno', 'nonsense']) assert.equal(openedLink(link), null)
  })

  it('waits for the page when it started the app', () => {
    const links = new LinkQueue()
    const opened: string[] = []
    links.came('usualbot://waiting')
    links.hand((link) => opened.push(link))
    links.came('usualbot://new')
    assert.deepEqual(opened, ['usualbot://waiting', 'usualbot://new'])
  })
})
