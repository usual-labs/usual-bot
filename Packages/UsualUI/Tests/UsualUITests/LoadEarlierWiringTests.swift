#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A hosted Mac chat: a press of Load earlier messages keeps the row in sight where it was,
    /// and a scroll from the end to the top of the window moves only by the scroll itself.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct LoadEarlierWiringTests {
        private let model = AppModel.demo()
        private let finder = ChatFinder()
        private let window = FocusWindow.make(width: 900, height: 700)

        private var thread: ChatThread { model.threads["scout"]! }
        private var items: [TranscriptItem] { thread.state.items }
        private var built: Set<Int> { finder.builtRows(in: "scout") }

        private struct Pane: View {
            let thread: ChatThread
            let finder: ChatFinder

            var body: some View {
                TranscriptView(thread: thread, agentName: "Scout")
                    .chatFinding(
                        finder, chat: "scout", isRoom: false, items: { [thread] in thread.state.items },
                        hasAll: { true }
                    )
                    .environment(\.accessibilityEnabled, true)
            }
        }

        private func show() {
            window.contentView = NSHostingView(rootView: Pane(thread: thread, finder: finder))
            window.makeKeyAndOrderFront(nil)
        }

        private func scrollView() -> TranscriptScrollView? {
            func find(_ view: NSView?) -> TranscriptScrollView? {
                guard let view else { return nil }
                if let scroll = view as? TranscriptScrollView { return scroll }
                return view.subviews.lazy.compactMap { find($0) }.first
            }
            return find(window.contentView)
        }

        private var seen: String {
            guard let viewport = scrollView()?.viewport else { return "no scroll view" }
            return "\(built.count) of \(items.count) built; at \(viewport.offset) of \(viewport.end)"
        }

        private func wait(_ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool)
            async throws
        {
            try await poll(
                what, every: .milliseconds(20), sourceLocation: sourceLocation,
                step: { window.contentView?.layoutSubtreeIfNeeded() }, seen: { seen }, until: done)
        }

        private func pass(_ seconds: Double) async throws {
            let end = Date().addingTimeInterval(seconds)
            repeat {
                window.contentView?.layoutSubtreeIfNeeded()
                // sleep-ok: the pass is a stretch of frames, so the fill can run.
                try await Task.sleep(for: .milliseconds(16))
            } while Date() < end
        }

        private func opened() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            try await wait("the opening window") {
                built.count >= min(TranscriptWindow.first, items.count) || built.contains(newest)
            }
            try await pass(0.4)
        }

        private func labelled(_ label: String) -> AnyObject? {
            func walk(_ element: Any) -> AnyObject? {
                // SwiftUI's elements answer AppKit's accessibility calls without its protocol.
                let object = element as AnyObject
                let name = object.accessibilityLabel?() ?? ""
                if name == label { return object }
                for child in object.accessibilityChildren?() ?? [] {
                    if let found = walk(child) { return found }
                }
                return nil
            }
            guard let host = window.contentView else { return nil }
            return walk(host)
        }

        private func onScreen(_ scroll: TranscriptScrollView) -> [(id: Int, place: CGFloat)] {
            let fold = scroll.viewport.offset
            let anchor = scroll.anchor
            return items.compactMap { item in
                guard let top = anchor?.top(of: item.id), let bottom = anchor?.bottom(of: item.id) else { return nil }
                guard bottom > fold, top < fold + scroll.viewport.height else { return nil }
                return (item.id, top - fold)
            }
        }

        /// No rows are added above while a live scroll is under way.
        @Test func rowsAreNotAddedAboveWhileTheScrollIsMoving() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            let scroll = try #require(scrollView())
            // Hold the fill before it can finish: a live scroll is a finger down or a coast.
            scroll.startLiveScroll()
            let held = built.count
            #expect(held < items.count, "the whole chat was built")
            // Keep the offset moving: a scroll that reports no move for 150 ms is treated as rest.
            let end = Date().addingTimeInterval(0.6)
            var up = true
            while Date() < end {
                let next = up ? max(scroll.viewport.offset - 20, 0) : scroll.viewport.offset + 20
                scroll.scroll(toOffset: next)
                window.contentView?.layoutSubtreeIfNeeded()
                up.toggle()
                // sleep-ok: one frame of the live scroll, so a fill lot could land if it ran.
                try await Task.sleep(for: .milliseconds(16))
            }
            #expect(built.count == held, "rows came in above while the scroll was moving: \(held) → \(built.count)")
            scroll.scroll(toOffset: max(scroll.viewport.offset - 200, 0))
            window.contentView?.layoutSubtreeIfNeeded()
            #expect(built.count == held, "rows came in above during the scroll: \(held) → \(built.count)")
            scroll.endLiveScroll()
            try await pass(0.4)
            #expect(built.count == held, "rows came in above after the scroll left the bottom")
        }

        /// Resting at the built edge: nothing arrives above, and the button stays.
        @Test func restingAtTheBuiltEdgeKeepsTheRowsOnScreen() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            let scroll = try #require(scrollView())
            scroll.startLiveScroll()
            scroll.scroll(toOffset: 0)
            window.contentView?.layoutSubtreeIfNeeded()
            scroll.endLiveScroll()
            window.contentView?.layoutSubtreeIfNeeded()
            #expect(built.count < items.count, "the whole chat was built")
            #expect(labelled("Load earlier messages") != nil, "the edge showed no Load earlier messages button")
            #expect(labelled("Loading earlier messages") == nil, "the opening fill showed Loading")
            let held = built.count
            try await pass(3)
            #expect(built.count == held, "rows came in above while resting at the button")
            #expect(labelled("Load earlier messages") != nil)
        }

        /// A live scroll that never reports its end does not resume the fill.
        @Test func aHoldWithNoEndOfScrollResumes() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            let scroll = try #require(scrollView())
            scroll.startLiveScroll()
            let held = built.count
            #expect(held < items.count, "the whole chat was built")
            try await pass(0.4)
            #expect(built.count == held, "the fill resumed under a scroll that never ended")
            scroll.endLiveScroll()
        }

        @Test func aPressKeepsTheRowInSightWhereItWas() async throws {
            try await opened()
            let scroll = try #require(scrollView())
            try await walk(
                "the top of the window", seen: { seen },
                until: {
                    scroll.viewport.offset <= 1 || scroll.viewport.end <= 40
                }
            ) {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: max(scroll.viewport.offset - 900, 0))
                scroll.endLiveScroll()
                try await pass(0.08)
            }
            try await pass(0.3)
            let before = try #require(onScreen(scroll).first)
            let builtBefore = built.count
            let button = try #require(labelled("Load earlier messages"), "no Load earlier messages button")
            #expect(button.accessibilityPerformPress?() == true)
            try await wait("the next rows") { built.count > builtBefore }
            try await pass(0.3)
            let after = try #require(scroll.anchor?.top(of: before.id))
            #expect(abs((after - scroll.viewport.offset) - before.place) < 1.5)
            #expect(built.count > builtBefore)
        }

        @Test func aScrollToTheTopOfTheWindowMovesOnlyByTheScroll() async throws {
            try await opened()
            let scroll = try #require(scrollView())
            let row = try #require(onScreen(scroll).first)
            var lastPlace = row.place
            var lastOffset = scroll.viewport.offset
            try await walk(
                "the top of the window", seen: { seen },
                until: {
                    scroll.viewport.offset <= 1 || scroll.viewport.end <= 40
                }
            ) {
                let next = max(scroll.viewport.offset - 400, 0)
                let asked = lastOffset - next
                scroll.startLiveScroll()
                scroll.scroll(toOffset: next)
                scroll.endLiveScroll()
                window.contentView?.layoutSubtreeIfNeeded()
                let offset = scroll.viewport.offset
                #expect(offset <= lastOffset + 1, "the offset jumped down from \(lastOffset) to \(offset)")
                #expect(
                    lastOffset - offset <= asked + 2,
                    "the offset moved \(lastOffset - offset) for a \(asked) scroll")
                if let top = scroll.anchor?.top(of: row.id) {
                    let place = top - offset
                    #expect(abs((place - lastPlace) - (lastOffset - offset)) < 3)
                    lastPlace = place
                }
                lastOffset = offset
            }
            #expect(built.count <= TranscriptWindow.first + TranscriptWindow.fillLot)
        }

        /// After the scroll leaves the bottom, rows stay put even after 3 seconds at rest.
        @Test func leavingTheBottomAddsNoRowsWithoutAPress() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            let scroll = try #require(scrollView())
            scroll.startLiveScroll()
            scroll.scroll(toOffset: max(scroll.viewport.offset - 400, 0))
            window.contentView?.layoutSubtreeIfNeeded()
            scroll.endLiveScroll()
            window.contentView?.layoutSubtreeIfNeeded()
            let held = built.count
            #expect(held < items.count, "the whole chat was built")
            try await pass(3)
            #expect(built.count == held, "rows came in above without a press: \(held) → \(built.count)")
            #expect(labelled("Load earlier messages") != nil)
        }

        /// A press at the opening page adds rows and keeps the row on screen.
        @Test func aPressBeforeTheWindowIsFilledAddsRowsAndKeepsPlace() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            let scroll = try #require(scrollView())
            scroll.startLiveScroll()
            scroll.scroll(toOffset: 0)
            window.contentView?.layoutSubtreeIfNeeded()
            scroll.endLiveScroll()
            window.contentView?.layoutSubtreeIfNeeded()
            #expect(built.count < items.count, "the whole chat was built")
            #expect(
                built.count <= TranscriptWindow.first + TranscriptWindow.fillLot, "more than the opening page was built"
            )
            let before = try #require(onScreen(scroll).first)
            let builtBefore = built.count
            let button = try #require(labelled("Load earlier messages"), "no Load earlier messages button")
            #expect(button.accessibilityPerformPress?() == true)
            try await wait("rows from the press") { built.count > builtBefore }
            #expect(
                built.count == builtBefore + TranscriptWindow.press,
                "a press built \(built.count) rows from \(builtBefore)")
            try await pass(0.3)
            let after = try #require(scroll.anchor?.top(of: before.id))
            #expect(abs((after - scroll.viewport.offset) - before.place) < 1.5)
        }

        /// Back at the bottom at rest, nothing fills in.
        @Test func backAtTheBottomAtRestTheFillResumes() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            let scroll = try #require(scrollView())
            scroll.startLiveScroll()
            scroll.scroll(toOffset: max(scroll.viewport.offset - 400, 0))
            window.contentView?.layoutSubtreeIfNeeded()
            scroll.endLiveScroll()
            window.contentView?.layoutSubtreeIfNeeded()
            let held = built.count
            #expect(held < items.count, "the whole chat was built")
            try await pass(0.4)
            #expect(built.count == held, "rows came in away from the bottom")
            scroll.startLiveScroll()
            scroll.scroll(toOffset: scroll.viewport.end)
            window.contentView?.layoutSubtreeIfNeeded()
            scroll.endLiveScroll()
            try await pass(1.2)
            #expect(built.count <= held, "rows came in at the bottom at rest: \(held) → \(built.count)")
        }

        /// No fill lot runs within 300 ms of a key press.
        @Test func noFillLotWithinThreeHundredMillisecondsOfAKey() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            let event = NSEvent.keyEvent(
                with: .keyDown, location: .zero, modifierFlags: [],
                timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                context: nil, characters: "a", charactersIgnoringModifiers: "a", isARepeat: false,
                keyCode: 0)!
            // A local monitor sees an event the app takes off its queue.
            // The hosted runner stops when a key is dispatched, so the test records the key
            // the way the monitor does (`LastInput.note`).
            LastInput.note(event.timestamp)
            let held = built.count
            #expect(held < items.count, "the whole chat was built")
            try await pass(0.25)
            #expect(built.count == held, "a lot ran within 300 ms of a key: \(held) → \(built.count)")
        }

        /// The button's name, its loading name, and the Mac hit row.
        @Test func theButtonNamesItselfAndKeepsTheHitRow() async throws {
            let host = FocusWindow.make(width: 400, height: 120)
            host.contentView = NSHostingView(
                rootView: LoadEarlierMessagesButton(loading: false) {}
                    .environment(\.accessibilityEnabled, true))
            host.makeKeyAndOrderFront(nil)
            host.contentView?.layoutSubtreeIfNeeded()
            // sleep-ok: the hosted button's accessibility frame lands a layout later.
            try await Task.sleep(for: .milliseconds(80))
            let rest = try #require(labelled(in: host, "Load earlier messages"))
            let frame = rest.accessibilityFrame?() ?? .zero
            #expect(frame.height >= LoadEarlierMessagesButton.hitHeight - 1)
            #expect(frame.height <= LoadEarlierMessagesButton.hitHeight + 8)

            host.contentView = NSHostingView(
                rootView: LoadEarlierMessagesButton(loading: true) {}
                    .environment(\.accessibilityEnabled, true))
            host.contentView?.layoutSubtreeIfNeeded()
            // sleep-ok: the loading name replaces the resting name on the next layout.
            try await Task.sleep(for: .milliseconds(50))
            #expect(labelled(in: host, "Loading earlier messages") != nil)
            #expect(labelled(in: host, "Load earlier messages") == nil)
            host.orderOut(nil)
        }

        private func labelled(in host: NSWindow, _ label: String) -> AnyObject? {
            func walk(_ element: Any) -> AnyObject? {
                let object = element as AnyObject
                let name = object.accessibilityLabel?() ?? ""
                if name == label { return object }
                for child in object.accessibilityChildren?() ?? [] {
                    if let found = walk(child) { return found }
                }
                return nil
            }
            guard let view = host.contentView else { return nil }
            return walk(view)
        }
    }
#endif
