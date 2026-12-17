#if os(macOS)
    import AppKit
    import Testing

    @testable import UsualUI

    /// The scroll view keeps the opening's pinned row at the top as the content changes, and lets
    /// it go when something else moves it. Built in a window that isn't on screen.
    @MainActor struct PinnedScrollTests {
        private let anchor = RowAnchor()
        private var contentTop: CGFloat { RowAnchor.headroom - 16 }
        private let twenty = Array(1...20)
        private let view = TranscriptScrollView()
        private let window = NSWindow(
            contentRect: CGRect(x: 0, y: 0, width: 400, height: 700), styleMask: [], backing: .buffered,
            defer: true)

        /// Rows 1–20, each 300 pt, placed as a layout does; `taller` grows the row at that index.
        @discardableResult private func place(taller: (index: Int, by: CGFloat)? = nil) -> CGFloat {
            let extra = taller?.by ?? 0
            let offsets: [CGFloat] = twenty.indices.map { index in
                CGFloat(index * 300) + ((taller.map { index > $0.index } ?? false) ? extra : 0)
            }
            let height = CGFloat(twenty.count * 300) + extra
            _ = anchor.top(of: twenty, at: offsets, height: height, padding: 16)
            return anchor.place(twenty, at: offsets, height: height, padding: 16)
        }

        /// Row 10 pinned and laid out: the scroll view goes to it, 24 pt under the top.
        private func opened() -> () -> Int {
            view.frame = CGRect(x: 0, y: 0, width: 400, height: 700)
            window.contentView?.addSubview(view)
            view.anchor = anchor
            var moved = 0
            view.movedByOthers = { moved += 1 }
            place()
            anchor.pin(10)
            view.measured(contentTop + 6_032)
            view.used(CGRect(x: 0, y: contentTop, width: 400, height: 6_032))
            return { moved }
        }

        /// The keys, VoiceOver or a selection dragged past the edge move the scroll view itself:
        /// the move stands, and the row isn't put back (round 7: undone until a wheel scroll).
        @Test func theKeysMoveAPinnedChat() {
            let moved = opened()
            #expect(view.viewport.offset == 2_692)
            #expect(moved() == 0)
            // Page Down.
            view.contentView.scroll(to: CGPoint(x: 0, y: contentTop + 3_400))
            #expect(view.viewport.offset == 3_400)
            #expect(moved() == 1)
            #expect(anchor.pinned(sight: contentTop + 3_400, height: 700, margin: 24, end: 0) == nil)
        }

        /// A message above the pinned row grows, as when the gateway's copy is longer. Its words
        /// are resized before the scroll view hears of the new height, and AppKit scrolls to keep
        /// their first line in sight (it doesn't in a window that isn't on screen, so this asks
        /// as it does). The row is still at the top.
        @Test func aMessageGrowingAboveKeepsThePin() {
            let words = SelectableTextView()
            words.string = "Two headline options"
            words.frame = CGRect(x: 0, y: contentTop + 2_416, width: 400, height: 300)
            view.documentView?.addSubview(words)
            let moved = opened()
            #expect(view.viewport.offset == 2_692)
            // The stack keeps the rows below the message where they were and starts higher.
            #expect(place(taller: (8, 476)) == RowAnchor.headroom - 476)
            words.rewrapping {
                words.setFrameSize(CGSize(width: 400, height: 776))
                _ = words.scrollToVisible(CGRect(x: 0, y: 0, width: 400, height: 20))
            }
            view.used(CGRect(x: 0, y: contentTop - 476, width: 400, height: 6_508))
            #expect(view.viewport.offset == 3_168)
            #expect(moved() == 0)
            // The window gets shorter: the row stays at the top.
            view.setFrameSize(CGSize(width: 400, height: 500))
            #expect(view.viewport.offset == 3_168)
            #expect(moved() == 0)
        }
    }
#endif
