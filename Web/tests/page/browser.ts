/** What jsdom leaves out and the page needs, before any of the page loads. Import it first. */
const layout = { phone: false }

/** Lays the page out as a phone's, or as a wide window's. */
export const setPhone = (phone: boolean) => (layout.phone = phone)

if (typeof window !== 'undefined') {
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  const phoneQuery = /max-width: 6\d\d/
  Object.assign(globalThis, { ResizeObserver: Observer, IntersectionObserver: Observer, IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, {
    matchMedia: (query: string) => ({
      get matches() {
        return phoneQuery.test(query) && layout.phone
      },
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    })
  })
  Object.assign(Element.prototype, { scrollIntoView: () => undefined, scrollTo: () => undefined, hasPointerCapture: () => false, setPointerCapture: () => undefined, releasePointerCapture: () => undefined })
  Object.assign(HTMLCanvasElement.prototype, { getContext: () => null })
  Object.assign(Range.prototype, { getBoundingClientRect: () => new DOMRect(10, 100, 200, 20), getClientRects: () => [] })
  let urls = 0
  Object.assign(URL, { createObjectURL: () => `blob:page/${++urls}`, revokeObjectURL: () => undefined })
}
