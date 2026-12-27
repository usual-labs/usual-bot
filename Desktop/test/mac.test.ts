import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, mock } from 'node:test'
import { bundledFrom } from '../src/bundled.js'
import { glanceFrom, glanceItems } from '../src/mac/glance.js'
import { HelperLines } from '../src/mac/helperLines.js'
import { HoldTimer } from '../src/mac/holdTimer.js'
import { chatIn, takeIncoming } from '../src/mac/incoming.js'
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

describe('the menu bar item’s lines', () => {
  const row = { path: '/g/a/c/b', name: 'Forge', title: 'Forge has a question' }
  it('say what waits and who works, or why there’s nothing', () => {
    assert.deepEqual(glanceItems(glanceFrom(null)), [{ label: 'Sign in to see your Bots here', path: null }])
    assert.deepEqual(
      glanceItems(glanceFrom({ signedIn: true, online: true, waiting: [row], working: [] })).map((item) => item.label),
      ['Waiting on you', 'Forge has a question']
    )
    assert.deepEqual(
      glanceItems(glanceFrom({ signedIn: true, online: false, waiting: [], working: [] })).map((item) => item.label),
      ['Not connected', 'Nothing waits on you']
    )
    assert.equal(glanceItems(glanceFrom({ signedIn: true, online: true, waiting: Array(12).fill(row), working: [] })).at(-1)?.label, '4 more in Usual Bot')
  })
  it('take only the page’s own addresses', () => {
    assert.deepEqual(glanceFrom({ signedIn: true, online: true, waiting: [{ ...row, path: '//hermes.example.com' }, { ...row, path: 'https://hermes.example.com' }] }).waiting, [])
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
  it('shows a chat or has it look, and nothing else', () => {
    assert.equal(chatIn('usualbotdesktop://open/g/home/c/juno'), '/g/home/c/juno')
    assert.equal(chatIn('usualbotdesktop://open/g/home/r/planning'), '/g/home/r/planning')
    assert.equal(chatIn('usualbotdesktop://open/settings/connection'), '/')
    assert.equal(chatIn('usualbotdesktop://look'), null)
    assert.equal(chatIn('https://hermes.example.com/g/home/c/juno'), null)
    assert.equal(chatIn('nonsense'), null)
  })
})
