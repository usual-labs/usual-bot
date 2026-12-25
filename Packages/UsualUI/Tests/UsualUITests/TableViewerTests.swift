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

            let viewer = PictureResponder(frame: .zero)
            content.addSubview(viewer)
            #expect(window.firstResponder === viewer)

            viewer.giveBack()
            let back = try #require(window.firstResponder as? NSTextView)
            #expect(back.isFieldEditor)
            #expect(back.delegate === field)
            viewer.removeFromSuperview()
        }

        /// The draft isn't all selected when the keyboard comes back: the next key goes where the
        /// cursor was, rather than replacing the draft.
        @Test func typingAfterClosingGoesWhereTheCursorWas() throws {
            let window = FocusWindow.make(width: 400, height: 200)
            let content = NSView(frame: NSRect(x: 0, y: 0, width: 400, height: 200))
            window.contentView = content
            let field = NSTextField(frame: NSRect(x: 10, y: 10, width: 200, height: 24))
            field.stringValue = "draft stays"
            content.addSubview(field)
            try #require(window.makeFirstResponder(field))
            let editor = try #require(window.firstResponder as? NSTextView)
            editor.selectedRange = NSRange(location: 5, length: 0)

            let viewer = PictureResponder(frame: .zero)
            content.addSubview(viewer)
            #expect(window.firstResponder === viewer)
            viewer.giveBack()
            viewer.removeFromSuperview()

            let back = try #require(window.firstResponder as? NSTextView)
            back.insertText("Q", replacementRange: back.selectedRange())
            #expect(back.string == "draftQ stays")
        }

        @Test func editCopyReachesTheViewerAndTheRestOfEditWaits() {
            let viewer = PictureResponder(frame: .zero)
            var copies = 0
            viewer.canCopy = { true }
            viewer.copyPicture = { copies += 1 }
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

        /// Lays the window out and runs what that queued until `done` holds and `state` stays the
        /// same for a few passes in a row: no clock, only work left or not.
        private func settle<State: Equatable>(
            _ window: NSWindow, until done: () -> Bool = { true }, state: () -> State
        ) {
            var last = state()
            var quiet = 0
            var passes = 0
            while (quiet < 3 || !done()) && passes < 200 {
                window.contentView?.layoutSubtreeIfNeeded()
                _ = RunLoop.main.run(mode: .default, before: .distantPast)
                let now = state()
                quiet = now == last ? quiet + 1 : 0
                last = now
                passes += 1
            }
        }

        private func bodies(_ id: Int) -> Int { PerfCounts.rowBodiesByItem[id, default: 0] }

        @Test func splittingAReplyParsesItOnceAndRunsItsRowNoMoreThanAPlainOne() {
            let look = Look()
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 1000, height: 800), styleMask: [.titled], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            ParseCounts.shared.watch(Self.reply)
            ParseCounts.shared.watch(Self.plain)
            window.contentView = NSHostingView(rootView: Rows(look: look))
            let counts = { [bodies(Self.ids.lowerBound), bodies(Self.ids.lowerBound + 1)] }
            settle(window, until: { counts().allSatisfy { $0 > 0 } }, state: counts)
            #expect(ParseCounts.shared.count(Self.reply) == 1)
            #expect(ParseCounts.shared.count(Self.plain) == 1)
            let split = bodies(Self.ids.lowerBound)
            let plain = bodies(Self.ids.lowerBound + 1)
            #expect(split == plain)

            // The chat changes around them: neither row runs again, and nothing parses again.
            for _ in 0..<3 {
                look.other += 1
                settle(window, state: counts)
            }
            #expect(bodies(Self.ids.lowerBound) == split)
            #expect(bodies(Self.ids.lowerBound + 1) == plain)
            #expect(ParseCounts.shared.count(Self.reply) == 1)
            window.close()
        }

        // MARK: - Scrolling the expanded table

        private static let tall: MarkdownTable = {
            let rows = (1...80).map { "| host-\($0) | eu-west | \($0 * 3) % | a note that runs on a little |" }
            let markdown =
                "| Server | Region | CPU | Notes |\n| --- | --- | ---: | --- |\n" + rows.joined(separator: "\n")
            for case .table(let table) in MarkdownBlock.parse(markdown) { return table }
            return MarkdownTable([])
        }()

        private func scrollViews(in view: NSView) -> [NSScrollView] {
            (view as? NSScrollView).map { [$0] } ?? view.subviews.flatMap(scrollViews)
        }

        /// The columns are measured when the view opens; scrolling its rows measures nothing again.
        @Test func scrollingTheExpandedTableMeasuresNothing() throws {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 1100, height: 800), styleMask: [.titled], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            let showing = TableShowing(request: TableShowing.Request(table: Self.tall, sort: nil))
            TableWords.watch(Self.tall)
            window.contentView = NSHostingView(rootView: TableViewer(showing: showing, close: {}))
            let host = try #require(window.contentView)
            let key = TableWords.measureKey(Self.tall)
            let count = { TableWords.measured[key, default: 0] }
            settle(window, until: { scrollViews(in: host).contains { $0.documentView?.frame.height ?? 0 > 2000 } }) {
                count()
            }
            let measured = count()
            #expect(measured > 0)
            let scroller = try #require(
                scrollViews(in: host).max {
                    ($0.documentView?.frame.height ?? 0) < ($1.documentView?.frame.height ?? 0)
                })
            for y in stride(from: 200, through: 1600, by: 200) {
                scroller.contentView.scroll(to: NSPoint(x: 0, y: CGFloat(y)))
                scroller.reflectScrolledClipView(scroller.contentView)
                settle(window) { scroller.contentView.bounds.minY }
            }
            #expect(scroller.contentView.bounds.minY > 1000)
            #expect(count() == measured)
            window.close()
        }

        // MARK: - Find's jump

        private func markers(in view: NSView) -> [NSView] {
            (view is JumpMarker.MarkerView ? [view] : []) + view.subviews.flatMap(markers)
        }

        /// Find matched a word only in the reply's table: the card is outlined, and the jump (the
        /// marker the conversation scrolls to) is on it, not on the words before it.
        @Test func findsJumpLandsOnTheCardThatHoldsThePhrase() async throws {
            // Not 7_300_000: `TimeRevealTests` counts that one's row across its run-loop spins.
            let item = TranscriptItem(
                id: 7_200_010,
                content: .assistant("Before.\n\n| Name | Note |\n| --- | --- |\n| one | a zebra crossing |\n\nAfter."))
            let finder = ChatFinder()
            finder.show("chat")
            finder.items = { [item] }
            finder.open()
            finder.query = "zebra crossing"
            finder.queryChanged()
            await finder.searched()
            #expect(finder.matches == [item.id])

            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 1000, height: 800), styleMask: [.titled], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(
                rootView: ItemView(item: item, agentName: "Ops", isWriting: true)
                    .environment(\.chatFinder, finder)
                    .environment(\.highlightedItem, item.id)
                    .frame(width: 900))
            let host = try #require(window.contentView)
            settle(window, until: { !markers(in: host).isEmpty }) { markers(in: host).map(\.frame.height) }
            let found = markers(in: host)
            #expect(found.count == 1)
            // "Before." alone is one line's bubble, about 53 pt outlined; the card is two rows
            // under its buttons' room.
            #expect((found.first?.frame.height ?? 0) > 80)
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
                        Text(verbatim: "A post card")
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
            settle(window, until: { place.row.height > 0 }, state: { [place.bar, place.row.height] })
            // One line's bubble is about 41 pt tall: its middle, not the long reply's.
            #expect(place.row.height > 500)
            #expect(place.bar - place.row.minY < 40)
            window.close()
        }
    }
#endif
