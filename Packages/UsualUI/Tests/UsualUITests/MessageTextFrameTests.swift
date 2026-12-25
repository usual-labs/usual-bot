#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A message's text view doesn't hear of other views' frame changes, and its holder doesn't
    /// post them (`SelectableTextView.viewDidMoveToWindow`). What AppKit used them for: an
    /// `NSTextView` looks for a clip view it's the document of, to fill it as it resizes. Its text
    /// container's width follows the text view's own frame notice, which stays. So after a window
    /// resize, a narrower column and a zoom step, every message's words still wrap at the text
    /// view's width, as a fresh layout does, and what's drawn from the layout (a selection and
    /// its Reply button, a link under the pointer, Find's marks) sits on the words.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct MessageTextFrameTests {
        @MainActor @Observable final class State {
            var zoom: DynamicTypeSize = .large
            var sidebar: CGFloat = 0
        }

        private struct Pane: View {
            let thread: ChatThread
            let finder: ChatFinder
            let state: State

            var body: some View {
                HStack(spacing: 0) {
                    // What the sidebar takes from the chat when it shows.
                    Color.gray.frame(width: state.sidebar)
                    TranscriptView(thread: thread, agentName: "Atlas")
                        .chatFinding(
                            finder, chat: "atlas", isRoom: false, items: { [thread] in thread.state.items },
                            hasAll: { true })
                }
                .environment(\.messageActions, MessageActions())
                .environment(\.messageTextSize, Theme.scaled(Theme.messageSize, for: state.zoom))
                .dynamicTypeSize(state.zoom)
                .font(Zoom.defaultFont(state.zoom))
                .environment(\.windowZoom, state.zoom)
                .environment(\.zoomCatchUp, MessageTextFrameTests.catchUp)
            }
        }

        static let catchUp = ZoomCatchUp()
        static let link = "https://hermes.example.com/docs/indexing"

        private let thread = ChatThread(contactID: "atlas") { nil }
        private let finder = ChatFinder()
        private let state = State()
        private let window = FocusWindow.make(width: 1000, height: 800)

        init() {
            let paragraph =
                "The nightly job rebuilds the search index from the last two days of changes, and the "
                + "fallback answers within 300 ms while it runs, so nothing waits on it."
            thread.replaceTranscript(
                with: (0..<16).map { index in
                    guard index.isMultiple(of: 2) else {
                        return HistoryMessage(
                            role: "assistant",
                            text: """
                                \(paragraph) \(paragraph)

                                See [the indexing notes](\(Self.link)) for how it's staged.

                                | Check | Before | After |
                                | --- | ---: | ---: |
                                | Median | 180 ms | 95 ms, measured on the staging copy of the index |

                                ```
                                search reindex --since 2d --staged --verbose
                                ```
                                """)
                    }
                    return HistoryMessage(role: "user", text: "What changed in the search service, \(index)?")
                })
            window.contentView = NSHostingView(rootView: Pane(thread: thread, finder: finder, state: state))
        }

        /// A selection is reported to SwiftUI after the pass (`reportSelection`), so this lets the
        /// main queue run between layouts until `done`.
        private func wait(
            _ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool
        ) async throws {
            try await poll(
                what, sourceLocation: sourceLocation, step: { window.contentView?.layoutSubtreeIfNeeded() }, until: done
            )
        }

        private func settle() async {
            for _ in 0..<10 {
                window.contentView?.layoutSubtreeIfNeeded()
                // sleep-ok: the main queue's turn after a layout.
                try? await Task.sleep(for: .milliseconds(5))
            }
        }

        /// The first reply's text view, as the chat shows it now.
        private var reply: SelectableTextView? { texts.first { $0.string.hasPrefix("The nightly job") } }

        /// The selected words' text view, the one the chat shows that reply in now, and the rows
        /// still at an earlier zoom: for a wait on the width that gives up.
        private func seenWidths(of selected: SelectableTextView) -> String {
            let shown = reply
            let scroll = window.contentView.flatMap { Self.scrollView(in: $0) }
            return "\(selected.bounds.width) wide, \(selected.window == nil ? "out of" : "in") the window; "
                + "the message's first text view \(shown.map { "\($0.bounds.width) wide" } ?? "gone")"
                + "\(shown === selected ? ", the same" : ", another"); "
                + "\(scroll?.zoomStage?.heldCount ?? -1) rows held at an earlier zoom"
        }

        private static func scrollView(in view: NSView) -> TranscriptScrollView? {
            if let scroll = view as? TranscriptScrollView { return scroll }
            return view.subviews.lazy.compactMap { scrollView(in: $0) }.first
        }

        /// Every message's text views, in or out of sight.
        private var texts: [SelectableTextView] {
            func find(_ view: NSView) -> [SelectableTextView] {
                ((view as? SelectableTextView).map { [$0] } ?? []) + view.subviews.flatMap(find)
            }
            return (window.contentView.map(find) ?? []).filter { $0.bounds.width > 0 }
        }

        /// The characters of each line, laid out by `layoutManager` in `container`.
        private static func lines(_ layoutManager: NSLayoutManager, _ container: NSTextContainer) -> [NSRange] {
            layoutManager.ensureLayout(for: container)
            var lines: [NSRange] = []
            let glyphs = layoutManager.glyphRange(for: container)
            layoutManager.enumerateLineFragments(forGlyphRange: glyphs) { _, _, _, range, _ in
                lines.append(layoutManager.characterRange(forGlyphRange: range, actualGlyphRange: nil))
            }
            return lines
        }

        /// The same text laid out afresh at `width`. The storage comes back too: a layout manager
        /// doesn't keep its own.
        private static func fresh(_ text: NSTextView, width: CGFloat) -> (
            NSLayoutManager, NSTextContainer, NSTextStorage
        ) {
            let storage = NSTextStorage(attributedString: text.textStorage ?? NSAttributedString())
            let layoutManager = NSLayoutManager()
            let container = NSTextContainer(size: CGSize(width: width, height: .greatestFiniteMagnitude))
            container.lineFragmentPadding = 0
            layoutManager.addTextContainer(container)
            storage.addLayoutManager(layoutManager)
            return (layoutManager, container, storage)
        }

        /// Where `range` is laid out, in the text view, from a fresh layout at its width.
        private static func freshRect(of range: NSRange, in text: NSTextView) -> CGRect {
            let (layoutManager, container, storage) = fresh(text, width: text.bounds.width)
            layoutManager.ensureLayout(for: container)
            defer { withExtendedLifetime(storage) {} }
            let glyphs = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            return layoutManager.boundingRect(forGlyphRange: glyphs, in: container)
                .offsetBy(dx: text.textContainerOrigin.x, dy: text.textContainerOrigin.y)
        }

        /// Every text view's container is as wide as it is, and its lines break where a fresh
        /// layout at that width breaks them.
        private func expectWrapped(_ when: String, sourceLocation: SourceLocation = #_sourceLocation) {
            let texts = texts
            #expect(texts.count > 20, "\(texts.count) text views", sourceLocation: sourceLocation)
            for text in texts {
                guard let layoutManager = text.layoutManager, let container = text.textContainer else { continue }
                #expect(
                    abs(container.size.width - text.bounds.width) < 0.5,
                    "\(when): container \(container.size.width) wide in a text view \(text.bounds.width) wide",
                    sourceLocation: sourceLocation)
                let fresh = Self.fresh(text, width: text.bounds.width)
                #expect(
                    Self.lines(layoutManager, container) == Self.lines(fresh.0, fresh.1),
                    "\(when): lines break elsewhere than a fresh layout's in \"\(text.string.prefix(40))\"",
                    sourceLocation: sourceLocation)
            }
        }

        /// The selection's Reply button sits just above its first line, as laid out now.
        private func expectButtonOnSelection(
            _ text: SelectableTextView, _ when: String, sourceLocation: SourceLocation = #_sourceLocation
        ) async throws {
            let range = text.selectedRange()
            let expected = Self.freshRect(of: range, in: text)
            try await wait("the Reply button over the selection") {
                guard let button = text.button else { return false }
                return abs(button.maxY - (expected.minY - 4)) < 0.5
            }
            #expect(text.selectedRange() == range, sourceLocation: sourceLocation)
        }

        /// A click at the middle of the link, as laid out afresh, is on the link.
        private func expectLinkUnderItsRect(_ when: String, sourceLocation: SourceLocation = #_sourceLocation) throws {
            let text = try #require(texts.first { $0.string.contains("indexing notes") })
            let storage = try #require(text.textStorage)
            var linkRange = NSRange()
            let start = (text.string as NSString).range(of: "indexing notes").location
            #expect(storage.attribute(.link, at: start, effectiveRange: &linkRange) != nil)
            let rect = Self.freshRect(of: linkRange, in: text)
            let point = CGPoint(x: rect.midX, y: rect.midY)
            let index = text.characterIndexForInsertion(at: point)
            #expect(
                NSLocationInRange(index, linkRange), "\(when): \(index) under the link's middle, not in \(linkRange)",
                sourceLocation: sourceLocation)
        }

        /// Find's marks are on the matched words: each mark's range is the word, and laid out
        /// where a fresh layout puts it.
        private func expectFindMarks(_ when: String, sourceLocation: SourceLocation = #_sourceLocation) {
            let marked = texts.filter { !$0.found.isEmpty }
            #expect(!marked.isEmpty, "\(when): no marks", sourceLocation: sourceLocation)
            for text in marked {
                guard let layoutManager = text.layoutManager, let container = text.textContainer else { continue }
                for range in text.found {
                    #expect(
                        (text.string as NSString).substring(with: range).lowercased() == "fallback",
                        sourceLocation: sourceLocation)
                    let glyphs = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
                    let drawn = layoutManager.boundingRect(forGlyphRange: glyphs, in: container)
                        .offsetBy(dx: text.textContainerOrigin.x, dy: text.textContainerOrigin.y)
                    let fresh = Self.freshRect(of: range, in: text)
                    #expect(
                        abs(drawn.minX - fresh.minX) < 0.5 && abs(drawn.minY - fresh.minY) < 0.5,
                        "\(when): a mark at \(drawn), the word at \(fresh)", sourceLocation: sourceLocation)
                }
            }
        }

        @Test(.focusTurn) func wordsWrapAtTheirWidthAfterAResizeANarrowerColumnAndAZoom() async throws {
            try await wait("the messages") { texts.count > 20 }
            await settle()
            expectWrapped("as opened")

            // Words selected in a reply that runs to several lines.
            var selected = try #require(reply)
            let words = (selected.string as NSString).range(of: "rebuilds the search index")
            selected.setSelectedRange(words)
            try await expectButtonOnSelection(selected, "as opened")

            finder.open()
            finder.query = "fallback"
            finder.queryChanged()
            await finder.searched()
            await settle()

            let changes: [(String, () -> Void)] = [
                ("a narrower window", { window.setContentSize(NSSize(width: 640, height: 800)) }),
                ("the sidebar shown", { state.sidebar = 220 }),
                ("a zoom step", { state.zoom = .xLarge }),
                (
                    "the sidebar hidden and the window wider",
                    {
                        state.sidebar = 0
                        window.setContentSize(NSSize(width: 1200, height: 800))
                    }
                ),
            ]
            for (when, change) in changes {
                let widthBefore = selected.bounds.width
                let anchor = window.contentView.flatMap { Self.scrollView(in: $0) }?.anchor
                let rowsBefore = anchor?.placedRows().map(\.id) ?? []
                change()
                // A zoom holds rows far from sight at their width (`StagedZoom`). Until its frame is
                // committed, the next width the stack is offered is the zoom's own column, not a
                // change that lets them go (`RowAnchor.settleColumn`): the next change waits for
                // that commit, which a busy main thread can put off for longer than `settle`.
                if when == "a zoom step" {
                    try await poll(
                        "the zoom to hold the rows far from sight",
                        step: { window.contentView?.layoutSubtreeIfNeeded() }, seen: { seenWidths(of: selected) }
                    ) { (Self.scrollView(in: window.contentView ?? NSView())?.zoomStage?.heldCount ?? 0) > 0 }
                    var committed = false
                    FrameMark.afterCommit { committed = true }
                    try await poll("the zoom's frame to be committed", seen: { seenWidths(of: selected) }) {
                        committed
                    }
                } else {
                    try await poll(
                        "\(when) to change the text's width from \(widthBefore)",
                        step: { window.contentView?.layoutSubtreeIfNeeded() },
                        seen: { seenWidths(of: selected) }
                    ) { (reply?.bounds.width ?? widthBefore) != widthBefore }
                }
                await settle()
                // A change can build the reply's row again, and then its words are in a new text
                // view: the old one, out of the window, keeps its width.
                if selected.window == nil { selected = try #require(reply) }
                expectWrapped(when)
                // The row held at the old zoom takes it as the column changes (`letGoAll`).
                if selected.selectedRange() != words {
                    let rowsNow = anchor?.placedRows().map(\.id) ?? []
                    #expect(
                        when.contains("window wider"),
                        "\(when) dropped the selection; rows built \(rowsBefore) before, \(rowsNow) after")
                    selected.setSelectedRange(words)
                }
                try await expectButtonOnSelection(selected, when)
                try expectLinkUnderItsRect(when)
                expectFindMarks(when)
            }
            finder.close()
            window.contentView = nil
        }
    }
#endif
