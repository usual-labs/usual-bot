import CoreGraphics
import Testing

@testable import HermesKit
@testable import UsualUI

#if os(macOS)
    import AppKit
    import SwiftUI
#endif

/// The Mac Reply popover's text: how tall it grows, and where the popover sits in its window.
struct ReplyFieldTests {
    /// TextKit's numbers for 15 pt system text with 3 pt between lines, measured on the Mac, and
    /// 3 pt above and below.
    private let height = GrowingTextHeight(lineHeight: 18, lineSpacing: 3, maxLines: 10, inset: 3)

    @Test func linesAre21PointsApartWithNoSpacingAfterTheLast() {
        #expect(height.lines(1) == 24)
        #expect(height.lines(2) == 45)
        #expect(height.lines(10) == 213)
    }

    @Test func itGrowsWithItsLinesUpToTenThenScrolls() {
        #expect(height.height(content: 24) == 24)
        #expect(height.height(content: 66) == 66)
        #expect(height.height(content: 213) == 213)
        #expect(!height.scrolls(content: 213))
        // An eleventh line: the editor stays ten lines tall and scrolls.
        #expect(height.height(content: 234) == 213)
        #expect(height.scrolls(content: 234))
    }

    /// One line fills the 24 pt the buttons are, so it sits on their centre.
    @Test func emptyTextIsOneLineTall() {
        #expect(height.height(content: 0) == 24)
    }

    /// A fraction of a point would cut the last line's descenders.
    @Test func aFractionRoundsUp() {
        #expect(height.height(content: 45.25) == 46)
    }

    @Test func aWideWindowKeepsTheFullWidthAndTheArrowOnTheWords() {
        let words = CGRect(x: 100, y: 40, width: 120, height: 20)
        let placement = ReplyPopoverPlacement(anchor: words, room: -300...900)
        #expect(placement.width == 400)
        #expect(placement.anchor == words)
    }

    /// The narrowest window is 448 pt, the rail's 88 and the chat's 360: room for 400 pt, moved in
    /// off the sidebar's side.
    @Test func theNarrowestWindowMovesItInside() {
        let words = CGRect(x: 20, y: 40, width: 80, height: 20)
        // The text view starts 104 pt into the window.
        let placement = ReplyPopoverPlacement(anchor: words, room: -104...344)
        #expect(placement.width == 400)
        #expect(placement.anchor.midX - 200 - 21 == -104)
        #expect(placement.anchor.minY == words.minY)
        #expect(placement.anchor.height == words.height)
    }

    @Test func aWindowNarrowerThanItNarrowsIt() {
        let placement = ReplyPopoverPlacement(anchor: CGRect(x: 20, y: 0, width: 80, height: 20), room: 0...300)
        #expect(placement.width == CGFloat(300 - 2 * 21))
        #expect(placement.anchor.midX == 150)
    }

    @Test func wordsNearAnEdgeMoveTheArrowInSoThePopoverStaysInside() {
        let room: ClosedRange<CGFloat> = -104...700
        let left = ReplyPopoverPlacement(anchor: CGRect(x: 0, y: 0, width: 40, height: 20), room: room)
        #expect(left.width == 400)
        #expect(left.anchor.midX - 200 - 21 == room.lowerBound)
        let right = ReplyPopoverPlacement(anchor: CGRect(x: 760, y: 0, width: 40, height: 20), room: room)
        #expect(right.anchor.midX + 200 + 21 == room.upperBound)
    }

    @Test func withoutAWindowItKeepsItsWidth() {
        let words = CGRect(x: 0, y: 0, width: 40, height: 20)
        #expect(ReplyPopoverPlacement(anchor: words, room: nil).width == 400)
        #expect(ReplyPopoverPlacement(anchor: words, room: nil).anchor == words)
    }
}

#if os(macOS)
    /// While Reply is open, a narrower window gives the popover a new placement.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct ReplyPopoverResizeTests {
        private let words =
            "The nightly job rebuilds the search index from the last two days of changes on the right."
        private let window = FocusWindow.make(width: 800, height: 240)
        private let host = NSHostingView(rootView: AnyView(EmptyView()))

        private func pane() throws -> some View {
            let model = AppModel.demo()
            let contact = try #require(model.contacts.first { $0.id == "forge" })
            let item = try #require(model.thread(for: contact).state.items.first)
            return MessageText(content: .mine(words, size: 15))
                .environment(\.quoteSelection, QuoteSelection(actions: MessageActions(), item: item))
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }

        private func show() throws {
            host.rootView = AnyView(try pane())
            window.contentView = host
            window.setFrameOrigin(NSPoint(x: 80, y: 80))
            window.makeKeyAndOrderFront(nil)
            host.layoutSubtreeIfNeeded()
        }

        private func wait(
            _ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool
        ) async throws {
            try await poll(
                what, sourceLocation: sourceLocation, step: { host.layoutSubtreeIfNeeded() }, until: done)
        }

        private var text: SelectableTextView? {
            func find(_ view: NSView) -> SelectableTextView? {
                if let text = view as? SelectableTextView { return text }
                return view.subviews.lazy.compactMap(find).first
            }
            return host.subviews.lazy.compactMap(find).first
        }

        private var popover: NSWindow? {
            (window.childWindows ?? []).first { $0.isVisible }
                ?? NSApp.windows.first { $0 !== window && $0.isVisible && $0.parent === window }
        }

        private var readers: Int {
            func count(_ view: NSView) -> Int {
                (view is WindowEdgesReader.PassThroughView ? 1 : 0)
                    + view.subviews.reduce(0) { $0 + count($1) }
            }
            return host.subviews.reduce(0) { $0 + count($1) }
        }

        @Test func aNarrowerWindowGivesTheOpenReplyANewPlacement() async throws {
            try show()
            try await wait("the message's words") { text != nil && (text?.bounds.width ?? 0) > 0 }
            #expect(readers == 0, "a MessageText with no Reply open added a window-edges reader")
            let view = try #require(text)
            let range = (view.string as NSString).range(of: "on the right")
            view.setSelectedRange(range)
            try await wait("Reply over the selection") { view.button != nil }
            view.replyToSelection(nil)
            try await wait("the Reply popover") { popover != nil }
            let opened = try #require(popover)
            let width = opened.frame.width
            let room = try #require(view.windowEdges)
            #expect(width > 0)
            #expect(readers == 1, "Reply opened without a window-edges reader")
            #expect(opened.frame.maxX <= window.frame.maxX + 2, "opened at \(opened.frame) in \(window.frame)")

            window.setContentSize(NSSize(width: 320, height: 240))
            try await wait("the window to narrow") { (window.contentView?.bounds.width ?? 800) < 400 }
            let narrowed = try #require(view.windowEdges)
            #expect(narrowed.upperBound - narrowed.lowerBound < room.upperBound - room.lowerBound)
            // A 320 pt window is too narrow for the opening's 400 pt field, so today's rules
            // give a new width. The test waits for that width, not for a count of frames.
            try await poll(
                "the open Reply popover to follow the narrower window",
                step: { host.layoutSubtreeIfNeeded() },
                seen: {
                    let now = popover
                    return
                        "popover \(now.map { "\($0.frame)" } ?? "gone"), opened \(width) wide, window \(window.frame), room \(narrowed)"
                }
            ) {
                guard let now = popover else { return false }
                return now.frame.width + 1 < width
            }
            let now = try #require(popover, "the Reply popover closed")
            #expect(now.frame.maxX <= window.frame.maxX + 2, "after resize \(now.frame) in \(window.frame)")
            #expect(
                now.frame.width + 1 < width,
                "placement stayed \(now.frame.width) wide after the window narrowed from \(room) to \(narrowed)"
            )
        }
    }
#endif
