import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, mock } from 'node:test'
import { bundledFrom } from '../src/bundled.js'
import { glanceFrom, waitingItems, widgetGlance } from '../src/mac/glance.js'
import { HelperLines } from '../src/mac/helperLines.js'
import { HoldTimer } from '../src/mac/holdTimer.js'
import { prepareAsks, takeAsks, writeAnswer } from '../src/mac/asks.js'
import { rosterFrom, writePictures } from '../src/mac/roster.js'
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
    assert.deepEqual(widgetGlance(waiting([row])).waiting, [{ chat: '', path: '/g/a/c/b', name: 'Forge', title: 'Forge wants to run a command', count: 1 }])
    assert.equal(widgetGlance(waiting([{ ...row, chat: 'forge' }, { ...row, id: 'ask/2' }])).waiting[0]?.count, 2)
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
      leave(root, 'one', { text: 'Read this', files: ['a.txt'], to: { chat: 'forge', name: 'Forge', gateway: 'home' } }, { 'a.txt': 'hello' })
      const [item] = takeIncoming(root)
      assert.equal(item?.text, 'Read this')
      assert.equal(new TextDecoder().decode(item?.files[0]?.data), 'hello')
      assert.deepEqual(item?.to, { chat: 'forge', name: 'Forge', gateway: 'home' })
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
      leave(root, 'outside', { text: 'x', to: { chat: 'forge' }, files: ['../../secret', '.hidden'] })
      leave(root, 'old', { text: 'late' })
      utimesSync(join(root, 'old', 'item.json'), 1, 1)
      assert.deepEqual(takeIncoming(root), [{ text: 'x', files: [], to: null }])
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

describe('what Shortcuts asks', () => {
  const id = '6B29FC40-CA47-1067-B31D-00DD010662DA'
  const within = (use: (root: string) => void) => {
    const root = mkdtempSync(join(tmpdir(), 'usual-bot-asks-'))
    try {
      prepareAsks(root, 0)
      use(root)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
  it('is taken once, and answered where the extension waits', () => {
    within((root) => {
      writeFileSync(join(root, 'Asks', `${id}.json`), JSON.stringify({ do: 'message', gateway: 'home', chat: 'forge', text: 'Hello', until: 20 }))
      assert.deepEqual(takeAsks(root, 10_000), [{ id, do: 'message', gateway: 'home', chat: 'forge', text: 'Hello', routine: '', until: 20_000 }])
      assert.deepEqual(takeAsks(root, 10_000), [])
      writeAnswer(root, id, { words: 'Sent to Forge.' })
      assert.deepEqual(JSON.parse(readFileSync(join(root, 'Answers', `${id}.json`), 'utf8')), { words: 'Sent to Forge.' })
      writeAnswer(root, '../../elsewhere', { words: '' })
      assert.deepEqual(readdirSync(root).sort(), ['Answers', 'Asks'])
    })
  })
  it('isn’t done late, or when it isn’t one', () => {
    within((root) => {
      writeFileSync(join(root, 'Asks', `${id}.json`), JSON.stringify({ do: 'message', chat: 'forge', text: 'Late', until: 5 }))
      writeFileSync(join(root, 'Asks', `${id.replace('6', '7')}.json`), JSON.stringify({ do: 'deleteEverything', until: 50 }))
      writeFileSync(join(root, 'Asks', 'other.json'), '{}')
      assert.deepEqual(takeAsks(root, 10_000), [])
    })
  })
})

describe('who there is, for the extensions', () => {
  it('is checked before it’s written', () => {
    assert.deepEqual(rosterFrom(null), { signedIn: false, gateway: '', gatewayName: null, chats: [], often: [] })
    assert.deepEqual(rosterFrom({ signedIn: true, gateway: 'home', chats: [{ id: 'forge', name: 'Forge', tint: 'url(x)' }, { id: '' }, null], often: ['forge', 3] }), {
      signedIn: true,
      gateway: 'home',
      gatewayName: null,
      chats: [{ id: 'forge', name: 'Forge', isRoom: false, tint: '#808080' }],
      often: ['forge']
    })
  })
  it('has pictures under names that stay in the folder, and drops a gone Bot’s', () => {
    const root = mkdtempSync(join(tmpdir(), 'usual-bot-roster-'))
    try {
      const picture = `data:image/png;base64,${Buffer.from('png').toString('base64')}`
      assert.equal(writePictures(root, { '../x': { light: picture, dark: picture }, forge: { light: picture, dark: 'data:text/html,no' } }), 3)
      assert.deepEqual(readdirSync(join(root, 'Pictures')).sort(), ['_2e_2e_2fx-dark.png', '_2e_2e_2fx-light.png', 'forge-light.png'])
      writePictures(root, { forge: { light: picture, dark: picture } })
      assert.deepEqual(readdirSync(join(root, 'Pictures')).sort(), ['forge-dark.png', 'forge-light.png'])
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
