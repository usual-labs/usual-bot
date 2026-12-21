#if os(macOS)
    import AppKit
    import Foundation
    import QuartzCore
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Messages a chat for `StagedZoomBench`, from `USUALBOT_ZOOM_BENCH_ROWS`.
    let zoomBenchRows = ProcessInfo.processInfo.environment["USUALBOT_ZOOM_BENCH_ROWS"].map {
        $0.split(separator: ",").map(String.init)
    }

    /// `USUALBOT_ZOOM_BENCH_ROWS=100,300,800 swift test --filter StagedZoomBench`: eight kept chats
    /// of real message rows in a window of the test's own that is never put on screen, each with
    /// that many messages built. Zooms in one step, as ⌘+ does, and times the main thread: the
    /// update and layout up to the first frame, each pause after it while the rest catch up, and
    /// a scroll through the whole chat on screen afterwards, a screen at a time. Off by default:
    /// it takes minutes. Main-thread time only; the window server's drawing isn't in it. `off800`
    /// runs 800 without staging (`ZoomStage.isOff`), as before it was staged.
    /// `USUALBOT_ZOOM_BENCH_OUT=<file>` appends the lines there too.
    @MainActor @Suite(.serialized, .enabled(if: zoomBenchRows != nil)) struct StagedZoomBench {

        @MainActor @Observable final class Window {
            var zoom: DynamicTypeSize = .large
            let kept: [Contact.ID] = (0..<8).map { "chat \($0)" }
            var shown: Contact.ID = "chat 0"
            @ObservationIgnored let sights = KeptSights()
            @ObservationIgnored let zooms = KeptZooms()
            @ObservationIgnored var threads: [Contact.ID: ChatThread] = [:]
            /// To the first message, which builds them all (`TranscriptWindow`); dropped once
            /// they're built, as a jump under way keeps the chat at its message.
            var jumps: [Contact.ID: MessageJump] = [:]
        }

        struct Root: View {
            let window: Window

            var body: some View {
                let hidden = window.kept.filter { $0 != window.shown }
                ZStack {
                    ForEach(window.kept, id: \.self) { chat in
                        if let thread = window.threads[chat] {
                            HeldWidth(chat: chat, order: hidden.firstIndex(of: chat)) {
                                TranscriptView(
                                    thread: thread, agentName: "Atlas",
                                    jump: window.jumps[chat]
                                )
                                .equatable()
                                .environment(
                                    \.conversationSight, window.sights.sight(of: chat, shown: chat == window.shown))
                            }
                        }
                    }
                }
                .environment(\.keptZooms, window.zooms)
                .environment(\.messageTextSize, Theme.scaled(Theme.messageSize, for: window.zoom))
                .dynamicTypeSize(window.zoom)
                .font(Zoom.defaultFont(window.zoom))
                .environment(\.windowZoom, window.zoom)
            }
        }

        /// Messages of uneven length, every third reply with a list, a table and code.
        static func history(_ count: Int) -> [HistoryMessage] {
            (0..<count).map { index in
                guard index.isMultiple(of: 2) else {
                    let paragraph =
                        "Review \(index). A made-up review of a change to the search service: the checks "
                        + "cover indexing, fallbacks and a staged rollout."
                    var reply = Array(repeating: paragraph, count: index % 5 + 1).joined(separator: "\n\n")
                    if index % 3 == 0 {
                        reply += """


                            **What changed**
                            - Indexing moved to a nightly job.
                            - The fallback answers within 300 ms.

                            | Check | Before | After |
                            | --- | ---: | ---: |
                            | Median | 180 ms | 95 ms |

                            ```
                            search reindex --since 2d
                            ```
                            """
                    }
                    return HistoryMessage(role: "assistant", text: reply)
                }
                return HistoryMessage(role: "user", text: "Look at item \(index) and tell me what changed.")
            }
        }

        private let window = Window()
        private let host = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1100, height: 760), styleMask: [.titled], backing: .buffered,
            defer: false)

        /// One frame's main-thread work: the update, layout and drawing it asks for, and what
        /// runs after it in the same turn of the main loop.
        @discardableResult private func frame() -> Double {
            let start = CACurrentMediaTime()
            for _ in 0..<2 {
                host.contentView?.layoutSubtreeIfNeeded()
                host.displayIfNeeded()
                CATransaction.flush()
                _ = CFRunLoopRunInMode(.defaultMode, 0, false)
            }
            return (CACurrentMediaTime() - start) * 1000
        }

        private func scrollViews() -> [TranscriptScrollView] {
            func find(_ view: NSView) -> [TranscriptScrollView] {
                (view as? TranscriptScrollView).map { [$0] } ?? view.subviews.flatMap(find)
            }
            return host.contentView.map(find) ?? []
        }

        private func shownScroll() -> TranscriptScrollView? { scrollViews().first(where: \.isShown) }

        /// Moves the conversation as the keys or a wheel do, which lets go of the row an opening
        /// or a jump holds at the top.
        static func move(_ scroll: TranscriptScrollView, to offset: CGFloat) {
            StagedZoomTests.move(scroll, to: offset)
        }

        private func write(_ line: String) {
            print(line)
            guard let path = ProcessInfo.processInfo.environment["USUALBOT_ZOOM_BENCH_OUT"] else { return }
            let data = Data((line + "\n").utf8)
            if let handle = FileHandle(forWritingAtPath: path) {
                handle.seekToEndOfFile()
                handle.write(data)
                try? handle.close()
            } else {
                FileManager.default.createFile(atPath: path, contents: data)
            }
        }

        private func build(_ count: Int) {
            // `USUALBOT_ZOOM_BENCH_KEPT_ROWS=<count>`: fewer in the chats kept out of sight.
            let kept = ProcessInfo.processInfo.environment["USUALBOT_ZOOM_BENCH_KEPT_ROWS"].flatMap(Int.init) ?? count
            for chat in window.kept {
                let thread = ChatThread(contactID: chat) { nil }
                thread.replaceTranscript(with: Self.history(chat == window.shown ? count : min(count, kept)))
                window.threads[chat] = thread
                window.jumps[chat] = MessageJump(contactID: chat, itemID: 0)
            }
            host.isReleasedWhenClosed = false
            host.contentView = NSHostingView(rootView: Root(window: window))
            // Each chat shown once, as the pane opens them, and the first last.
            for chat in window.kept.reversed() {
                window.shown = chat
                window.sights.show(chat, of: window.kept)
                for _ in 0..<4 { frame() }
            }
            window.jumps = [:]
            for _ in 0..<4 { frame() }
            // At the end of the chat, as it opens. Twice: a jump that landed brings its message
            // back into sight once more (`ConversationScroll.viewportChanged`).
            for _ in 0..<2 {
                if let scroll = shownScroll() {
                    Self.move(scroll, to: max(scroll.viewport.contentHeight - scroll.viewport.height, 0))
                }
                for _ in 0..<4 { frame() }
            }
        }

        /// Scrolls the chat on screen from its end to its top a screen at a time: each step's time.
        private func scrollThrough() -> [Double] {
            guard let scroll = shownScroll() else { return [] }
            var steps: [Double] = []
            var offset = scroll.viewport.offset
            while offset > 0 {
                offset = max(offset - scroll.viewport.height, 0)
                Self.move(scroll, to: offset)
                steps.append(frame())
            }
            return steps
        }

        private func line(_ name: String, _ first: Double, _ pauses: [Double]) -> String {
            let total = pauses.reduce(0, +)
            return String(
                format: "%@: first %.0f ms, after it %.0f ms in %d pauses, longest %.0f ms", name, first, total,
                pauses.count, pauses.max() ?? 0)
        }

        /// `800` or `off800`: with the zoom staged, or without (`ZoomStage.isOff`).
        @Test(arguments: zoomBenchRows ?? []) func oneStep(rows argument: String) {
            let off = argument.hasPrefix("off")
            let rows = Int(argument.drop(while: { !$0.isNumber })) ?? 100
            Self.prepare(off: off)
            defer { Self.prepare(off: false) }
            build(rows)
            let built = window.threads.values.map { $0.state.items.count }.reduce(0, +)
            let viewport = shownScroll()?.viewport
            write(
                (off ? "unstaged, " : "")
                    + "\(rows) rows a chat, 8 kept chats, \(built) messages, \(Int(viewport?.contentHeight ?? 0)) pt tall, "
                    + "at \(Int(viewport?.offset ?? 0)), \(Int(viewport?.height ?? 0)) in sight")
            let first = { () -> Double in
                window.zoom = .xLarge
                return frame()
            }()
            let pauses = StagedZoomBench.catchUp(frame: frame)
            write(line("  one step", first, pauses))
            let steps = scrollThrough()
            write(
                String(
                    format: "  scroll to the top after: %d screens, %.0f ms in all, longest %.0f ms (%@)", steps.count,
                    steps.reduce(0, +), steps.max() ?? 0, steps.map { String(Int($0)) }.joined(separator: " ")))
        }
    }
#endif

#if os(macOS)
    extension StagedZoomBench {
        /// The catch-up that follows a step once zooming stops: one pause, if it lets anything go.
        static func catchUp(frame: () -> Double) -> [Double] {
            let start = CACurrentMediaTime()
            ZoomCatchUp.catchUp()
            let pause = (CACurrentMediaTime() - start) * 1000 + frame()
            return pause > 1 ? [pause] : []
        }

        static func prepare(off: Bool) { ZoomStage.isOff = off }
    }
#endif
