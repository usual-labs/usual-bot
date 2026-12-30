// @vitest-environment jsdom
/** Which edges of a chat or a list blur (src/components/scrollEdges.ts). */
import './browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchEdges } from '@/components/scrollEdges'

describe('what’s under a scroller’s ends', () => {
  let resized: Array<() => void> = []
  beforeEach(() => {
    resized = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(told: () => void) {
          resized.push(told)
        }
        observe() {}
        disconnect() {}
      }
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  function page(content: number) {
    document.body.innerHTML = '<div data-edges><div id="scroller"><div></div></div></div>'
    const holder = document.querySelector<HTMLElement>('[data-edges]')!
    const scroller = document.querySelector<HTMLElement>('#scroller')!
    const size = { content }
    Object.defineProperty(scroller, 'clientHeight', { value: 500 })
    Object.defineProperty(scroller, 'scrollHeight', { get: () => size.content })
    const scrollTo = (top: number) => {
      scroller.scrollTop = top
      scroller.dispatchEvent(new Event('scroll'))
    }
    return { holder, scroller, size, scrollTo }
  }

  it('is nothing when it all fits, and follows as more comes in', () => {
    const { holder, scroller, size } = page(500)
    watchEdges(scroller)
    expect(holder.dataset.under).toBe('')
    size.content = 900
    resized.forEach((told) => told())
    expect(holder.dataset.under).toBe('bottom')
  })

  it('is only the other end at either one, and both in between', () => {
    const { holder, scroller, scrollTo } = page(2000)
    const stop = watchEdges(scroller)
    expect(holder.dataset.under).toBe('bottom')
    scrollTo(700)
    expect(holder.dataset.under).toBe('top bottom')
    // Half a pixel short of the end, as a zoomed page can be.
    scrollTo(1499.5)
    expect(holder.dataset.under).toBe('top')
    stop()
    expect(holder.dataset.under).toBeUndefined()
  })
})
