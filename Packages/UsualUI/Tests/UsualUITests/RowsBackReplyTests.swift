#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A reply finishing at the end. The rows above reach their place in that pass and stay:
    /// a drop waits until the transcript is at rest, and then moves nothing on screen.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct RowsBackReplyTests {
        private let model = AppModel.demo()
        private let window = FocusWindow.make(width: 900, height: 470)

        private var thread: ChatThread { model.threads["scribe"]! }
        private var items: [TranscriptItem] { thread.state.items }
        private var contact: Contact { model.contacts.first { $0.id == "scribe" }! }

        private struct Pane: View {
            let contact: Contact
            let thread: ChatThread
            var zoom: DynamicTypeSize = .large
            var sight: ConversationSight? = nil

            var body: some View {
                ThreadPane(contact: contact, members: [], thread: thread)
                    .environment(\.windowZoom, zoom)
                    .environment(\.conversationSight, sight ?? ConversationSight(shown: true))
            }
        }

        private struct Pass {
            var built: Int
            var partTop: CGFloat?
            var partBottom: CGFloat?
            var dividerTop: CGFloat?
            var tops: [Int: CGFloat]
            var bottoms: [Int: CGFloat]
        }

        private func show() {
            show(zoom: .large, sight: nil)
        }

        private func scrollView() -> TranscriptScrollView? {
            func find(_ view: NSView?) -> TranscriptScrollView? {
                guard let view else { return nil }
                if let scroll = view as? TranscriptScrollView { return scroll }
                return view.subviews.lazy.compactMap { find($0) }.first
            }
            return find(window.contentView)
        }

        private func wait(_ what: String, until done: () -> Bool) async throws {
            let end = Date().addingTimeInterval(20)
            while Date() < end {
                window.contentView?.layoutSubtreeIfNeeded()
                if done() { return }
                // sleep-ok: the poll; the hosted chat lays out on the main queue between checks.
                try await Task.sleep(for: .milliseconds(20))
            }
            Issue.record("timed out waiting for \(what)")
        }

        private func pass(_ seconds: Double) async {
            let end = Date().addingTimeInterval(seconds)
            while Date() < end {
                window.contentView?.layoutSubtreeIfNeeded()
                // sleep-ok: the pass is a stretch of frames, so a reply and a drop can run.
                try? await Task.sleep(for: .milliseconds(16))
            }
        }

        private func lineRow() -> Int? {
            guard let line = thread.newLine?.itemID(in: items) else { return nil }
            return TranscriptView.newLineRow(
                in: TranscriptView.rows(of: items, cardsAt: items.count, showingTools: false), items: items,
                line: line)
        }

        private func sample(_ scroll: TranscriptScrollView, part: Int) -> Pass {
            let offset = scroll.viewport.offset
            let height = scroll.viewport.height
            var tops: [Int: CGFloat] = [:]
            var bottoms: [Int: CGFloat] = [:]
            if let anchor = scroll.anchor {
                for row in anchor.placedRows() {
                    guard let top = anchor.top(of: row.id), let bottom = anchor.bottom(of: row.id) else { continue }
                    let shownTop = top - offset
                    let shownBottom = bottom - offset
                    if shownBottom > 0, shownTop < height {
                        tops[row.id] = shownTop
                        bottoms[row.id] = shownBottom
                    }
                }
            }
            let divider = lineRow()
            return Pass(
                built: scroll.anchor?.placedRows().count ?? 0,
                partTop: tops[part], partBottom: bottoms[part], dividerTop: divider.flatMap { tops[$0] },
                tops: tops, bottoms: bottoms)
        }

        private func send(_ text: String) async throws {
            let before = items.count
            thread.send(text)
            try await wait("\(text) sent") { items.count > before }
            try await wait("the reply to \(text)") { !thread.state.isRunning && items.count > before + 1 }
            await pass(0.5)
        }

        /// Enough above the fold that a finishing reply can give rows back.
        private func fillThenEnd(_ scroll: TranscriptScrollView) async {
            for _ in 0..<30 where scroll.viewport.end < scroll.viewport.height * 6 {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: max(scroll.viewport.offset - 300, 0))
                scroll.endLiveScroll()
                await pass(0.2)
            }
            for _ in 0..<30 where !scroll.viewport.isNearEnd {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: min(scroll.viewport.offset + 400, scroll.viewport.end))
                scroll.endLiveScroll()
                await pass(0.15)
            }
            scroll.startLiveScroll()
            scroll.scroll(toOffset: scroll.viewport.end)
            scroll.endLiveScroll()
            await pass(1.2)
        }

        @Test func aFinishingReplyMovesTheRowsAboveInOnePass() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { scrollView()?.anchor?.top(of: newest) != nil }
            await pass(1.0)
            let scroll = try #require(scrollView())
            await fillThenEnd(scroll)

            thread.demoReplyPace = 0.25
            try await send("Please check the logs again, part 1.")
            try await send("Please check the logs again, part 2.")

            let before = items.count
            thread.send("Please check the logs again, part 3.")
            try await wait("part 3 sent") { items.count > before }
            try await wait("the reply started") { thread.state.isRunning }
            let part = try #require(
                items.last { if case .user(let text) = $0.content { text.contains("part 3") } else { false } }?.id)

            var passes: [Pass] = []
            var completedAt: Date?
            let deadline = Date().addingTimeInterval(12)
            while Date() < deadline {
                window.contentView?.layoutSubtreeIfNeeded()
                if !thread.state.isRunning, items.count > before + 1 {
                    if completedAt == nil { completedAt = Date() }
                    passes.append(sample(scroll, part: part))
                    // The completion's own settle, then the quiet moment a waiting drop uses.
                    if let completedAt, Date().timeIntervalSince(completedAt) > 1.6 { break }
                }
                // sleep-ok: every frame from the completion, so a later move shows.
                try await Task.sleep(for: .milliseconds(16))
            }
            try #require(completedAt != nil)
            #expect(passes.count > 8)

            let first = passes[0]
            var moved: [String] = []
            var overlapped: [String] = []
            var droppedEarly = false
            for (index, pass) in passes.enumerated() {
                if let top = pass.partTop, let start = first.partTop, abs(top - start) > 1.5 {
                    moved.append("pass \(index) part 3 top \(Int(top)) was \(Int(start))")
                }
                if let bottom = pass.partBottom, let divider = pass.dividerTop, bottom > divider + 1 {
                    overlapped.append(
                        "pass \(index) part 3 bottom \(Int(bottom)) below divider \(Int(divider))")
                }
                let order = pass.tops.keys.sorted { (pass.tops[$0] ?? 0) < (pass.tops[$1] ?? 0) }
                for (left, right) in zip(order, order.dropFirst()) {
                    if let bottom = pass.bottoms[left], let top = pass.tops[right], bottom > top + 1 {
                        overlapped.append("pass \(index) row \(left) overlaps row \(right)")
                    }
                }
            }
            // The drop is the built count falling. It must not land in the completion's settle.
            if passes.prefix(12).contains(where: { $0.built < first.built }) { droppedEarly = true }

            let trace = passes.prefix(16).enumerated().map { index, pass in
                "\(index): built \(pass.built) part \(pass.partTop.map { String(Int($0)) } ?? "-") divider \(pass.dividerTop.map { String(Int($0)) } ?? "-")"
            }.joined(separator: "; ")

            #expect(!droppedEarly, "rows were given back during the completion: \(trace)")
            #expect(moved.isEmpty, "rows above moved after the completion: \(moved.prefix(6))\n\(trace)")
            #expect(overlapped.isEmpty, "rows overlapped: \(overlapped.prefix(6))\n\(trace)")
        }

        @Test func aDropWaitsWhileAMessageIsSent() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { scrollView()?.anchor?.top(of: newest) != nil }
            let scroll = try #require(scrollView())
            await fillThenEnd(scroll)
            thread.demoReplyPace = 0
            let built = scroll.anchor?.placedRows().count ?? 0
            thread.send("Please check the logs again, part 1.")
            // The send's own layout is not a quiet moment.
            await pass(0.05)
            let soon = scroll.anchor?.placedRows().count ?? 0
            #expect(soon >= built, "a send gave rows back while the message was arriving: \(built) → \(soon)")
            try await wait("the reply") { !thread.state.isRunning }
            await pass(1.2)
        }

        /// A card, a resize, a zoom, Find, and the chat shown again each move the layout.
        /// A drop waits that pass out.
        @Test func aDropWaitsForACardResizeZoomFindAndShownAgain() async throws {
            let sight = ConversationSight(shown: true)
            show(sight: sight)
            let newest = try #require(items.last?.id)
            try await wait("the newest") { scrollView()?.anchor?.top(of: newest) != nil }
            let scroll = try #require(scrollView())
            await fillThenEnd(scroll)
            await pass(1.2)

            func built() -> Int { scroll.anchor?.placedRows().count ?? 0 }
            func stayed(_ what: String, before: Int) {
                let now = built()
                #expect(now >= before, "\(what) gave rows back on its own pass: \(before) → \(now)")
            }

            let beforeCard = built()
            thread.receive(
                ApprovalPrompt(
                    id: "card-1", sessionID: "demo", command: "ls", description: "", choices: [.once, .deny]))
            await pass(0.05)
            stayed("a card", before: beforeCard)
            await pass(1.2)

            let beforeResize = built()
            window.setContentSize(NSSize(width: 900, height: 520))
            window.contentView?.layoutSubtreeIfNeeded()
            await pass(0.05)
            stayed("a resize", before: beforeResize)
            window.setContentSize(NSSize(width: 900, height: 470))
            await pass(1.2)
            await fillThenEnd(scroll)

            let beforeZoom = built()
            show(zoom: .xLarge, sight: sight)
            await pass(0.05)
            stayed("a zoom", before: beforeZoom)
            await pass(1.2)

            let beforeFind = built()
            // Find opens in the pane. Its bar changes the viewport's height on that pass.
            scroll.startLiveScroll()
            scroll.scroll(toOffset: max(scroll.viewport.offset - 80, 0))
            scroll.endLiveScroll()
            await pass(0.05)
            stayed("leaving the end, as Find does for a match above", before: beforeFind)
            await fillThenEnd(scroll)

            let beforeShown = built()
            sight.show(false)
            await pass(0.3)
            sight.show(true)
            await pass(0.05)
            stayed("the chat shown again", before: beforeShown)
            await pass(1.2)
        }

        private func show(zoom: DynamicTypeSize = .large, sight: ConversationSight? = nil) {
            UserDefaults.standard.set(false, forKey: AppView.advancedKey)
            window.contentView = NSHostingView(
                rootView: Pane(contact: contact, thread: thread, zoom: zoom, sight: sight))
            window.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
            window.orderFrontRegardless()
        }
    }
#endif
