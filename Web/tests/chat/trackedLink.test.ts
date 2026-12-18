/**
 * Port of HermesKitTests/TrackedLinkTests.swift and UsualUITests/TrackedLinkRowTests.swift
 * (src/model/chat/trackedLink.ts, trackedLinkStore.ts, src/features/thread/linkPreviews.ts): GitHub
 * pull-request and Linear issue links, Hermes 1.0's answers for them, and which of a reply's links
 * get a state chip and which a page card.
 */
import { describe, expect, it } from 'vitest'
import { ApiFailure } from '@/api'
import { foundLinks, replyLinks } from '@/features/thread/linkPreviews'
import { GatewayHTTPFailure } from '@/gateway/http'
import { readTrackedStatus, spokenTracked, type TrackedLink, trackedLabel, trackedLink, trackedPath } from '@/model/chat/trackedLink'
import { failedFor, freshFor, TrackedLinkStore } from '@/model/chat/trackedLinkStore'

describe('trackedLink', () => {
  it('recognises pull requests', () => {
    expect(trackedLink('https://github.com/acme/web/pull/123')).toEqual({ kind: 'pullRequest', owner: 'acme', repo: 'web', number: 123 })
    expect(trackedLink('http://www.github.com/a-b/x.y_z/pull/7/files#r1')).toEqual({ kind: 'pullRequest', owner: 'a-b', repo: 'x.y_z', number: 7 })
    expect(trackedLabel(trackedLink('https://github.com/acme/web/pull/123/')!)).toBe('PR #123')
  })

  it('refuses what is not a pull request', () => {
    for (const text of [
      'https://github.com/acme/web/issues/123',
      'https://github.com/acme/web/pull/0123',
      'https://github.com/acme/web/pull/0',
      'https://github.com/acme/web/pull/99999999999',
      'https://github.com/-acme/web/pull/1',
      'https://github.com/ac--me/web/pull/1',
      'https://github.com/acme/../pull/1',
      'https://github.com/acme/web/pull/',
      'https://gist.github.com/acme/web/pull/1',
      'https://github.com:8443/acme/web/pull/1',
      'https://user@github.com/acme/web/pull/1',
      'ftp://github.com/acme/web/pull/1'
    ]) {
      expect(trackedLink(text), text).toBeNull()
    }
  })

  it('recognises Linear issues', () => {
    expect(trackedLink('https://linear.app/Acme/issue/eng-42/fix-the-thing')).toEqual({ kind: 'linearIssue', workspace: 'acme', identifier: 'ENG-42' })
    expect(trackedLabel(trackedLink('https://linear.app/acme/issue/ENG-42#comment-1')!)).toBe('ENG-42')
  })

  it('refuses what is not a Linear issue', () => {
    for (const text of [
      'https://linear.app/acme/project/eng-42',
      'https://linear.app/acme/issue/ENG-042',
      'https://linear.app/acme/issue/42-ENG',
      'https://linear.app/acme/issue/ENGINEERING1-4',
      'https://linear.app/acme/issue/ENG-42/slug/more',
      'https://linear.app/_acme/issue/ENG-42',
      'https://example.com/acme/issue/ENG-42'
    ]) {
      expect(trackedLink(text), text).toBeNull()
    }
  })

  it('asks the route for the Bot', () => {
    expect(trackedPath(trackedLink('https://github.com/acme/web/pull/5')!, 'my bot')).toBe('/api/git/github-pr?owner=acme&repo=web&number=5&profile=my%20bot')
    expect(trackedPath(trackedLink('https://linear.app/acme/issue/ENG-42')!, 'default')).toBe('/api/linear/issue?workspace=acme&identifier=ENG-42&profile=default')
  })

  it("reads a pull request's state", () => {
    const pr: TrackedLink = { kind: 'pullRequest', owner: 'acme', repo: 'web', number: 5 }
    const status = readTrackedStatus({ owner: 'acme', repo: 'web', number: 5, title: ' Add search ', state: 'merged', draft: false, merged: true }, pr)
    expect(status).toEqual({ state: 'merged', name: 'Merged', title: 'Add search' })
    expect(readTrackedStatus({ state: 'reopened' }, pr)).toBeNull()
    expect(readTrackedStatus({ state: 'started' }, pr)).toBeNull()
  })

  it("reads an issue's state", () => {
    const issue: TrackedLink = { kind: 'linearIssue', workspace: 'acme', identifier: 'ENG-42' }
    expect(readTrackedStatus({ identifier: 'ENG-42', title: 'Fix it', stateName: 'In Review', stateType: 'started', stateColor: '#f2c94c' }, issue)).toEqual({
      state: 'started',
      name: 'In Review',
      title: 'Fix it'
    })
    // No name of its own: the kind's.
    expect(readTrackedStatus({ stateType: 'completed' }, issue)?.name).toBe('Done')
    expect(readTrackedStatus({ stateType: 'merged' }, issue)).toBeNull()
  })

  it('says the state to a screen reader', () => {
    expect(spokenTracked({ kind: 'pullRequest', owner: 'acme', repo: 'web', number: 12 }, { state: 'merged', name: 'Merged', title: 'Add search' })).toBe('Pull request 12, Merged: Add search')
    expect(spokenTracked({ kind: 'linearIssue', workspace: 'acme', identifier: 'ENG-4' }, null)).toBe('ENG-4')
  })
})

describe('TrackedLinkStore', () => {
  const pr: TrackedLink = { kind: 'pullRequest', owner: 'acme', repo: 'web', number: 5 }

  /** A fake gateway: what it was asked, and its answer. */
  function fake(answer: (gatewayId: string) => unknown = () => ({ state: 'open', title: 'T' })) {
    const gateway = { asked: [] as string[], now: 0, answer }
    const store = new TrackedLinkStore(
      (gatewayId) =>
        async <T>(path: string) => {
          gateway.asked.push(path)
          const value = gateway.answer(gatewayId)
          if (value instanceof Error) throw value
          return value as T
        },
      () => gateway.now
    )
    return { gateway, store }
  }

  it('keeps answers per gateway and Bot', async () => {
    const { gateway, store } = fake()
    expect((await store.status(pr, 'one', 'default'))?.state).toBe('open')
    expect((await store.status(pr, 'one', 'default'))?.state).toBe('open')
    expect(store.kept(pr, 'one', 'default')?.state).toBe('open')
    expect(gateway.asked.length).toBe(1)
    await store.status(pr, 'one', 'forge')
    expect(store.kept(pr, 'two', 'default')).toBeNull()
    await store.status(pr, 'two', 'default')
    expect(gateway.asked.length).toBe(3)
  })

  it('asks again after a few minutes', async () => {
    const { gateway, store } = fake()
    await store.status(pr, 'one', 'default')
    gateway.now += freshFor + 1
    expect(store.kept(pr, 'one', 'default')).toBeNull()
    await store.status(pr, 'one', 'default')
    expect(gateway.asked.length).toBe(2)
  })

  it('shows the plain link for a while after a failure', async () => {
    const { gateway, store } = fake(() => new GatewayHTTPFailure(404, 'pull request not found or not accessible', { detail: 'pull request not found or not accessible' }))
    expect(await store.status(pr, 'one', 'default')).toBeNull()
    expect(await store.status(pr, 'one', 'default')).toBeNull()
    expect(gateway.asked.length).toBe(1)
    // Another pull request is still asked: the gateway has the route.
    await store.status({ ...pr, number: 6 }, 'one', 'default')
    expect(gateway.asked.length).toBe(2)
    gateway.now += failedFor + 1
    await store.status(pr, 'one', 'default')
    expect(gateway.asked.length).toBe(3)
  })

  it('stops asking a gateway without the routes, until it signs out', async () => {
    const { gateway, store } = fake((id) => (id === 'old' ? new GatewayHTTPFailure(404, 'Not Found', { detail: 'Not Found' }) : { state: 'open' }))
    await store.status(pr, 'old', 'default')
    await store.status({ kind: 'linearIssue', workspace: 'acme', identifier: 'ENG-1' }, 'old', 'default')
    expect(gateway.asked.length).toBe(1)
    expect(await store.status(pr, 'new', 'default')).not.toBeNull()
    expect(gateway.asked.length).toBe(2)
    store.forget('old')
    await store.status(pr, 'old', 'default')
    expect(gateway.asked.length).toBe(3)
  })

  it('stops asking a gateway that serves its page', async () => {
    const { gateway, store } = fake(() => '<!doctype html><title>Hermes</title>')
    await store.status(pr, 'one', 'default')
    await store.status({ ...pr, number: 6 }, 'one', 'default')
    expect(gateway.asked.length).toBe(1)
  })

  it('asks again next time when it was offline', async () => {
    let online = false
    const { gateway, store } = fake(() => (online ? { state: 'draft' } : new ApiFailure(0, 'offline', 'Offline')))
    expect(await store.status(pr, 'one', 'default')).toBeNull()
    online = true
    expect((await store.status(pr, 'one', 'default'))?.state).toBe('draft')
    expect(gateway.asked.length).toBe(2)
  })
})

describe('a reply’s links', () => {
  it('split pull requests and issues from pages', () => {
    const reply =
      'Merged in https://github.com/acme/web/pull/12, see [the issue](https://linear.app/acme/issue/ENG-4) and [the docs](https://docs.example.com/search). Again: https://github.com/acme/web/pull/12/files.'
    const found = foundLinks(reply)
    expect(found.tracked.map((item) => item.link)).toEqual([
      { kind: 'pullRequest', owner: 'acme', repo: 'web', number: 12 },
      { kind: 'linearIssue', workspace: 'acme', identifier: 'ENG-4' }
    ])
    expect(found.pages).toEqual(['https://docs.example.com/search'])
  })

  it('keep at most six chips', () => {
    const pulls = Array.from({ length: 8 }, (_, index) => `https://github.com/acme/web/pull/${index + 1}`).join(' ')
    const found = foundLinks(`${pulls} and https://docs.example.com/a`)
    expect(found.tracked.length).toBe(6)
    expect(found.pages).toEqual(['https://docs.example.com/a'])
  })

  it('come from the words and tables, not code, pictures or Sources', () => {
    const reply = [
      'See www.example.org/a and <https://example.net/b>.',
      '![chart](https://img.example.com/c.png) `https://code.example.com/d`',
      '```',
      'https://fenced.example.com/e',
      '```',
      '| Site | Link |',
      '| --- | --- |',
      '| Docs | [docs](https://docs.example.com/f) |',
      'MEDIA:https://media.example.com/g.png'
    ].join('\n')
    expect(replyLinks(reply, new Set(), 10)).toEqual(['https://www.example.org/a', 'https://example.net/b', 'https://docs.example.com/f'])
    expect(replyLinks(reply, new Set(['https://example.net/b']), 10)).toEqual(['https://www.example.org/a', 'https://docs.example.com/f'])
  })
})
