/** How wide the side pane is (src/features/pane/paneWidth.ts), and when it covers the chat. */
import { expect, it } from 'vitest'
import { idealPaneWidth, minPaneWidth, shownPaneWidth } from '@/features/pane/paneWidth'
import { chatMinWidth, railWidth } from '@/features/sidebar/sidebarWidth'

it('is what you asked for, as far as the chat can spare it', () => {
  expect(shownPaneWidth(idealPaneWidth, 1180)).toBe(idealPaneWidth)
  expect(shownPaneWidth(5000, 1180)).toBe(1180 - railWidth - chatMinWidth)
  expect(shownPaneWidth(100, 1180)).toBe(minPaneWidth)
})

it('covers the chat when even its least doesn’t fit', () => {
  const least = railWidth + chatMinWidth + minPaneWidth
  expect(shownPaneWidth(idealPaneWidth, least)).toBe(minPaneWidth)
  expect(shownPaneWidth(idealPaneWidth, least - 1)).toBeNull()
})
