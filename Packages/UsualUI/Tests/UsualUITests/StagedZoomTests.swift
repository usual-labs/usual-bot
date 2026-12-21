#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// A zoom reaches the rows in sight in its first update, and the rest after it
    /// (`StagedZoom`). Built with the real conversation scroll views in a window that isn't on
    /// screen; each row counts its bodies and the zoom it was built at. Counts, not time.
    @MainActor @Suite(.serialized) struct StagedZoomTests {
        @MainActor @Observable final class Window {
            var zoom: DynamicTypeSize = .large
            var shown: Contact.ID = "forge"
            let kept: [Contact.ID] = ["forge", "atlas", "finch"]
            @ObservationIgnored let sights = KeptSights()
            @ObservationIgnored let zooms = KeptZooms()
        }

        /// What each row was built at, by chat and row.
        @MainActor final class Log {
            var bodies: [String: Int] = [:]
            var sizes: [String: DynamicTypeSize] = [:]

            func ran(_ chat: Contact.ID, _ row: Int, _ size: DynamicTypeSize) {
                bodies["\(chat) \(row)", default: 0] += 1
                sizes["\(chat) \(row)"] = size
            }

            func bodies(of chat: Contact.ID) -> Int {
                bodies.filter { $0.key.hasPrefix("\(chat) ") }.values.reduce(0, +)
            }
        }

        struct Row: View {
            let chat: Contact.ID
            let row: Int
            let log: Log
            @Environment(\.dynamicTypeSize) private var size
            @Environment(\.messageTextSize) private var textSize

            var body: some View {
                let _ = log.ran(chat, row, size)
                Text(verbatim: "\(chat) \(row)")
                    .font(.system(size: textSize))
                    .frame(height: 30 * Zoom.factor(size))
            }
        }

        struct Conversation: View, @MainActor Equatable {
            let chat: Contact.ID
            let sight: ConversationSight
            let log: Log

            var body: some View {
                ConversationScroll {
                    ForEach(0..<StagedZoomTests.rows, id: \.self) { row in
                        Row(chat: chat, row: row, log: log).row(of: row)
                    }
                }
                .environment(\.conversationSight, sight)
            }

            static func == (lhs: Self, rhs: Self) -> Bool { lhs.chat == rhs.chat && lhs.sight === rhs.sight }
        }

        /// As `appPreferences` sets the window's zoom.
        struct Root: View {
            let window: Window
            let log: Log

            var body: some View {
                // As the pane keeps its chats (`ThreadPane.keptTranscripts`).
                let hidden = window.kept.filter { $0 != window.shown }
                ZStack {
                    ForEach(window.kept, id: \.self) { chat in
                        HeldWidth(chat: chat, order: hidden.firstIndex(of: chat)) {
                            Conversation(
                                chat: chat, sight: window.sights.sight(of: chat, shown: chat == window.shown),
                                log: log
                            )
                            .equatable()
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

        static let rows = 60
        private let window = Window()
        private let log = Log()
        private let host = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 500, height: 400), styleMask: [.titled], backing: .buffered,
            defer: false)

        init() {
            ZoomCatchUp.finish()
            ZoomCatchUp.delay = .seconds(60)
            host.isReleasedWhenClosed = false
            host.contentView = NSHostingView(rootView: Root(window: window, log: log))
            window.sights.show("forge", of: window.kept)
            settle()
        }

        /// Lays out and runs the main loop a little, as the turns after a change do.
        private func settle() {
            for _ in 0..<6 {
                host.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
        }

        /// Lets everything held go, kept chats and then their rows.
        private func catchUp() {
            for _ in 0..<20 {
                ZoomCatchUp.finish()
                settle()
                if ZoomCatchUp.waiting == 0 { return }
            }
        }

        /// The update the change brings, and nothing after it.
        private func firstUpdate() {
            host.contentView?.layoutSubtreeIfNeeded()
        }

        private func rows(of chat: Contact.ID, at size: DynamicTypeSize) -> Int {
            (0..<Self.rows).count { log.sizes["\(chat) \($0)"] == size }
        }

        @Test func aZoomTouchesNoRowOfAKeptChatBeforeItsFrame() {
            log.bodies = [:]
            window.zoom = .xLarge
            firstUpdate()
            #expect(log.bodies(of: "atlas") == 0)
            #expect(log.bodies(of: "finch") == 0)
            // The rows in sight are at the new zoom; not every row is.
            #expect(rows(of: "forge", at: .xLarge) > 0)
            #expect(rows(of: "forge", at: .xLarge) < Self.rows)

            catchUp()
            for chat in window.kept { #expect(rows(of: chat, at: .xLarge) == Self.rows, "\(chat)") }
        }

        @Test func quickStepsLayOutTheRestOnce() {
            log.bodies = [:]
            var inSight: [Int] = []
            for zoom in [DynamicTypeSize.xLarge, .xxLarge, .xxxLarge] {
                window.zoom = zoom
                settle()
                inSight.append(rows(of: "forge", at: zoom))
            }
            catchUp()
            #expect(rows(of: "forge", at: .xxxLarge) == Self.rows)
            // Every row once at the last zoom, and only those in sight at the two before.
            #expect(log.bodies(of: "forge") <= Self.rows + inSight[0] + inSight[1])
            for chat: Contact.ID in ["atlas", "finch"] { #expect(log.bodies(of: chat) == Self.rows, "\(chat)") }
        }

        @Test func theRestCatchUpOnTheirOwn() async throws {
            ZoomCatchUp.delay = .milliseconds(20)
            window.zoom = .small
            settle()
            #expect(ZoomCatchUp.waiting > 0)
            // Awaited: the catch-up runs on the main actor, which a test holds while it runs.
            for _ in 0..<2000 where window.kept.contains(where: { rows(of: $0, at: .small) < Self.rows }) {
                firstUpdate()
                // sleep-ok: hands the main actor to the catch-up's own slices, which wait on it
                try await Task.sleep(for: .milliseconds(2))
            }
            for chat in window.kept { #expect(rows(of: chat, at: .small) == Self.rows, "\(chat)") }
        }

        @Test func aKeptChatShownBeforeItsTurnIsAtTheNewZoom() {
            window.zoom = .xLarge
            settle()
            #expect(rows(of: "atlas", at: .xLarge) == 0)
            window.shown = "atlas"
            window.sights.show("atlas", of: window.kept)
            firstUpdate()
            // What it shows: its end, where a conversation opens.
            let shown = (0..<Self.rows).filter { log.sizes["atlas \($0)"] == .xLarge }
            #expect(!shown.isEmpty)
            #expect(shown.contains(Self.rows - 1))
            catchUp()
            #expect(rows(of: "atlas", at: .xLarge) == Self.rows)
        }
    }
#endif
