/** Ports of UsualUI's InlineLinkTests and InlineLinkCardTests: how a link in a reply reads. */
import { describe, expect, it } from 'vitest'
import { breakableLabel, cutLabel, hidesAddress, inlineLink, linkCardPlace, linkCardState, linkCardTitle, linkSpoken } from '@/model/chat/inlineLink'

const label = (address: string, written = address) => inlineLink(address, written)?.label

describe('a link in a reply', () => {
  it('reads a pull request or issue as its number', () => {
    for (const address of ['https://github.com/acme/web/pull/254', 'https://github.com/acme/web/pull/254/files', 'https://www.github.com/acme/web/pull/254', 'https://github.com/acme/web/issues/254#issuecomment-9']) expect(label(address), address).toBe('#254')
    expect(inlineLink('https://github.com/acme/web/pull/254', '')).toMatchObject({ kind: 'pullRequest', tracked: { kind: 'pullRequest', owner: 'acme', repo: 'web', number: 254 } })
    // Hermes has no route that looks an issue up.
    expect(inlineLink('https://github.com/acme/web/issues/254', '')).toMatchObject({ kind: 'issue', tracked: null })
    expect(inlineLink('https://linear.app/usual-demo/issue/doc-42/rank', 'https://linear.app/usual-demo/issue/doc-42/rank')).toMatchObject({ kind: 'linearIssue', label: 'DOC-42' })
  })

  it('reads a page as its site and a path of words', () => {
    expect(label('https://turbopuffer.com/docs/write')).toBe('turbopuffer.com/docs/write')
    expect(label('https://www.example.com/getting-started/v2/')).toBe('example.com/g…ing-started/v2')
    expect(label('https://docs.example.com/write#limits')).toBe('docs.example.com/write')
    // Ids, hashes, numbers, queries and file names say nothing: the site alone.
    for (const path of ['p/8f3a2c91', 'docs?q=write', 'index.html', 'blog/2024/write', '']) expect(label(`https://example.com/${path}`), path).toBe('example.com')
    expect(label('https://search-metrics.example.com/reports/weekly/latency')).toBe('search-metric…weekly/latency')
    expect(label('https://bücher.example/regal')).toBe('bücher.example/regal')
    expect(label('https://Docs.Example.COM/Write')).toBe('docs.example.com/Write')
    expect(cutLabel('a'.repeat(28))).toBe('a'.repeat(28))
  })

  it('keeps a link’s own words, and leaves other links alone', () => {
    expect(label('https://grafana.example.com/d/8f3a2c/search?from=now-7d', 'the search dashboard')).toBe('the search dashboard')
    expect(label('https://github.com/acme/web/pull/12', 'github.com/acme/web/pull/12')).toBe('#12')
    expect(label('http://www.example.com/docs', 'www.example.com/docs')).toBe('example.com/docs')
    for (const address of ['mailto:ivy@example.com', 'usualbot://chat/forge', 'file:///tmp/notes.md', 'notes/plan.md']) expect(inlineLink(address, address), address).toBeNull()
  })

  it('has a card only where the label hides the address', () => {
    const hides = (address: string, written = address) => hidesAddress(inlineLink(address, written)!, address)
    expect(hides('https://docs.example.com/write')).toBe(false)
    expect(hides('https://www.docs.example.com/write/')).toBe(false)
    expect(hides('https://search-metrics.example.com/reports/weekly/latency')).toBe(true)
    expect(hides('https://docs.example.com/write?tab=2')).toBe(true)
    expect(hides('https://docs.example.com/write', 'the guide')).toBe(true)
    expect(hides('https://github.com/acme/web/issues/3')).toBe(true)
  })

  it('says what it is on its card', () => {
    const address = 'https://github.com/usual-demo/docs-site/pull/128'
    const link = inlineLink(address, address)!
    const merged = { state: 'merged', name: 'Merged', title: 'Build the docs index every night' } as const
    expect(linkCardState(link, merged, address)).toBe('Merged · PR #128')
    expect(linkCardTitle(link, merged, address)).toBe('Build the docs index every night')
    expect(linkCardTitle(link, null, address)).toBeNull()
    expect(linkCardPlace(link, address)).toBe('github.com/usual-demo/docs-site')
    expect(linkSpoken(link, merged)).toBe('Pull request, Merged')
    const page = 'https://example.com/' + 'a'.repeat(90)
    expect(linkCardTitle(inlineLink(page, page)!, null, page)).toHaveLength(73)
    expect(linkCardState(inlineLink('https://github.com/a/b/issues/254', 'x')!, null, 'https://github.com/a/b/issues/254')).toBe('Issue #254')
  })

  it('breaks only between its parts', () => {
    expect(breakableLabel('docs.example.com/write')).toBe('docs.\u200Bexample.\u200Bcom/\u200Bwrite')
    expect(breakableLabel('a-b/')).toBe('a-\u200Bb/')
  })
})
