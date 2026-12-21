#if os(macOS)
    import AppKit
    import Observation
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The Mac table viewer's hold on the keyboard, and what a split reply costs a long chat.
    @MainActor struct TableViewerTests {
        // MARK: - The keyboard

        /// Typing in the message box, the window's first responder is its shared field editor. The
        /// viewer takes the keyboard while it's up and, closed by any route, gives it back to the
        /// field, not to the editor the field has let go of.
        @Test func closingGivesTheKeyboardBackToTheFieldThatHadIt() throws {
            let window = FocusWindow.make(width: 400, height: 200)
            let content = NSView(frame: NSRect(x: 0, y: 0, width: 400, height: 200))
            window.contentView = content
            let field = NSTextField(frame: NSRect(x: 10, y: 10, width: 200, height: 24))
            content.addSubview(field)
            try #require(window.makeFirstResponder(field))
            let editor = try #require(window.firstResponder as? NSTextView)
            #expect(editor.isFieldEditor)

            let viewer = TableResponder(frame: .zero)
            content.addSubview(viewer)
            #expect(window.firstResponder === viewer)

            viewer.giveBack()
            let back = try #require(window.firstResponder as? NSTextView)
            #expect(back.isFieldEditor)
            #expect(back.delegate === field)
            viewer.removeFromSuperview()
        }

        @Test func editCopyReachesTheViewerAndTheRestOfEditWaits() {
            let viewer = TableResponder(frame: .zero)
            var copies = 0
            viewer.copyTable = { copies += 1 }
            // What Edit › Copy sends down the responder chain.
            #expect(viewer.tryToPerform(#selector(NSText.copy(_:)), with: nil))
            #expect(copies == 1)
            #expect(
                viewer.validateMenuItem(
                    NSMenuItem(title: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")))
            #expect(
                !viewer.validateMenuItem(
                    NSMenuItem(title: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")))
        }

        // MARK: - What a split costs

        @Observable final class Look {
            var other = 0
        }

        /// Item IDs no other test uses: the count is kept for the whole process.
        private static let ids = 7_200_000..<7_200_003

        /// A long reply with three tables, its text unique to this test.
        private static let reply: String = {
            let table = (1...12).map { "| row \($0) | \($0 * 10) ms | fine |" }.joined(separator: "\n")
            let paragraph = String(repeating: "A long paragraph about the counting test. ", count: 20)
            return (1...3).map { "\(paragraph)\($0)\n\n| Name | Time | State |\n| --- | ---: | --- |\n\(table)" }
                .joined(separator: "\n\n") + "\n\nThat's the three of them, from TableViewerTests."
        }()

        private static let plain = String(repeating: "A reply with no table at all, from TableViewerTests. ", count: 60)

        /// The first row in a stack runs its body once more than the rest as the window first
        /// lays out, so it's neither of the two compared.
        private static let items = [
            TranscriptItem(id: ids.lowerBound + 2, content: .assistant("First, from TableViewerTests.")),
            TranscriptItem(id: ids.lowerBound + 1, content: .assistant(plain)),
            TranscriptItem(id: ids.lowerBound, content: .assistant(reply)),
        ]

        private struct Rows: View {
            let look: Look

            var body: some View {
                let _ = look.other
                VStack {
                    ForEach(TableViewerTests.items) { item in
                        // Still writing: no detection of dates and numbers, whose answer runs a row again
                        // once it comes, sooner for a short text than a long one.
                        ItemView(item: item, agentName: "Ops", isWriting: true).equatable()
                    }
                }
                .frame(width: 900)
            }
        }

        private func settle(_ window: NSWindow) {
            for _ in 0..<6 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
        }

        private func bodies(_ id: Int) -> Int { PerfCounts.rowBodiesByItem[id, default: 0] }

        @Test func splittingAReplyParsesItOnceAndRunsItsRowNoMoreThanAPlainOne() {
            let look = Look()
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 1000, height: 800), styleMask: [.titled], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(rootView: Rows(look: look))
            settle(window)
            #expect(ParseCounts.shared.count(Self.reply) == 1)
            #expect(ParseCounts.shared.count(Self.plain) == 1)
            let split = bodies(Self.ids.lowerBound)
            let plain = bodies(Self.ids.lowerBound + 1)
            #expect(split == plain)

            // The chat changes around them: neither row runs again, and nothing parses again.
            for _ in 0..<3 {
                look.other += 1
                settle(window)
            }
            #expect(bodies(Self.ids.lowerBound) == split)
            #expect(bodies(Self.ids.lowerBound + 1) == plain)
            #expect(ParseCounts.shared.count(Self.reply) == 1)
            window.close()
        }

        // MARK: - The hover bar's place

        final class Place {
            var bar: CGFloat = 0
            var row: CGRect = .zero
        }

        /// A message's row as `MessageRow` lays it out: the content (reply, then its link
        /// previews) says where its middle is, and the hover bar sits level with that.
        private struct BarRow: View {
            let place: Place

            var body: some View {
                VStack(alignment: .leading, spacing: 4) {
                    VStack(alignment: .leading, spacing: 8) {
                        SplitReply(text: TableViewerTests.barReply)
                        Text(verbatim: "A link preview")
                    }
                    .alignmentGuide(.messageMiddle) { $0[explicit: .messageMiddle] ?? $0[VerticalAlignment.center] }
                }
                .overlay(alignment: Alignment(horizontal: .trailing, vertical: .messageMiddle)) {
                    Color.clear.frame(width: 1, height: 28)
                        .onGeometryChange(for: CGFloat.self) {
                            $0.frame(in: .global).midY
                        } action: {
                            place.bar = $0
                        }
                }
                .onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .global)
                } action: {
                    place.row = $0
                }
                .frame(width: 900)
            }
        }

        private static let barReply =
            "A short line first.\n\n| Name | Time |\n| --- | ---: |\n"
            + (1...20).map { "| row \($0) | \($0) ms |" }.joined(separator: "\n") + "\n\nAnd a line after."

        @Test func theHoverBarSitsBesideTheFirstTextBubbleNotTheCard() {
            let place = Place()
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 1000, height: 3000), styleMask: [.titled],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(rootView: BarRow(place: place))
            settle(window)
            // One line's bubble is about 41 pt tall: its middle, not the long reply's.
            #expect(place.row.height > 500)
            #expect(place.bar - place.row.minY < 40)
            window.close()
        }
    }
#endif
