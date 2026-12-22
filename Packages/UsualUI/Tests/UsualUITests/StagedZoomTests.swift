#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// A zoom reaches the rows in sight in its first update, and the rest after it
    /// (`StagedZoom`). Built with the real conversation scroll views in windows that aren't on
    /// screen; each row counts its bodies and the zoom and width it was built at. Counts, not time.
    @MainActor @Suite(.serialized) struct StagedZoomTests {
        /// This suite's own catch-up: others running alongside zoom too.
        static let catchUp = ZoomCatchUp()

        @MainActor @Observable final class Window {
            var zoom: DynamicTypeSize = .large
            var shown: Contact.ID = "forge"
            /// The transcript's load (`ChatThread.transcriptLoad`): a reload numbers rows afresh.
            var reload = 0
            let kept: [Contact.ID] = ["forge", "atlas", "finch"]
            @ObservationIgnored let sights = KeptSights()
            @ObservationIgnored let zooms = KeptZooms()
        }

        /// What each row was built at, by chat and row.
        @MainActor final class Log {
            var bodies: [String: Int] = [:]
            var sizes: [String: DynamicTypeSize] = [:]
            var widths: [String: CGFloat] = [:]

            func ran(_ chat: String, _ row: Int, _ size: DynamicTypeSize) {
                bodies["\(chat) \(row)", default: 0] += 1
                sizes["\(chat) \(row)"] = size
            }

            func bodies(of chat: String) -> Int {
                bodies.filter { $0.key.hasPrefix("\(chat) ") }.values.reduce(0, +)
            }
        }

        struct Row: View {
            let chat: String
            let row: Int
            let log: Log
            @Environment(\.dynamicTypeSize) private var size
            @Environment(\.messageTextSize) private var textSize

            var body: some View {
                let _ = log.ran(chat, row, size)
                Text(verbatim: "\(chat) \(row)")
                    .font(.system(size: textSize))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .frame(height: 30 * Zoom.factor(size))
                    .onGeometryChange(for: CGFloat.self, of: \.size.width) { [log] in log.widths["\(chat) \(row)"] = $0
                    }
            }
        }

        struct Conversation: View, @MainActor Equatable {
            /// The chat, and the window it's in when it isn't the main one's.
            let chat: Contact.ID
            var window = ""
            let sight: ConversationSight?
            let reload: Int
            let log: Log

            var body: some View {
                ConversationScroll(reload: reload) {
                    ForEach(0..<StagedZoomTests.rows, id: \.self) { row in
                        Row(chat: "\(window)\(chat)", row: row, log: log).row(of: row)
                    }
                }
                .environment(\.conversationSight, sight)
            }

            static func == (lhs: Self, rhs: Self) -> Bool {
                lhs.chat == rhs.chat && lhs.sight === rhs.sight && lhs.reload == rhs.reload
            }
        }

        /// As `appPreferences` sets the window's zoom.
        struct Zoomed<Content: View>: View {
            let zoom: DynamicTypeSize
            @ViewBuilder let content: Content

            var body: some View {
                content
                    .environment(\.messageTextSize, Theme.scaled(Theme.messageSize, for: zoom))
                    .dynamicTypeSize(zoom)
                    .font(Zoom.defaultFont(zoom))
                    .environment(\.windowZoom, zoom)
                    .environment(\.zoomCatchUp, StagedZoomTests.catchUp)
            }
        }

        struct Root: View {
            let window: Window
            let log: Log

            var body: some View {
                // As the pane keeps its chats (`ThreadPane.keptTranscripts`).
                let hidden = window.kept.filter { $0 != window.shown }
                Zoomed(zoom: window.zoom) {
                    ZStack {
                        ForEach(window.kept, id: \.self) { chat in
                            HeldWidth(chat: chat, order: hidden.firstIndex(of: chat)) {
                                Conversation(
                                    chat: chat, sight: window.sights.sight(of: chat, shown: chat == window.shown),
                                    reload: window.reload, log: log
                                )
                                .equatable()
                            }
                        }
                    }
                    .environment(\.keptZooms, window.zooms)
                }
            }
        }

        /// Another window with the chat on screen in it, as a chat's own window is.
        struct Other: View {
            let window: Window
            let log: Log

            var body: some View {
                Zoomed(zoom: window.zoom) {
                    Conversation(chat: "forge", window: "other ", sight: nil, reload: window.reload, log: log)
                }
            }
        }

        static let rows = 300
        private let window = Window()
        private let log = Log()
        /// Wide, so the column grows with the zoom (`Theme.columnWidth`).
        private let host = Self.host(width: 1100)

        static func host(width: CGFloat) -> NSWindow {
            let host = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 500), styleMask: [.titled], backing: .buffered,
                defer: false)
            host.isReleasedWhenClosed = false
            return host
        }

        init() {
            host.contentView = NSHostingView(rootView: Root(window: window, log: log))
            window.sights.show("forge", of: window.kept)
            settle()
        }

        /// Lays out and lets the main loop run what's waiting, as the turns after a change do,
        /// without waiting for anything.
        private func settle(_ hosts: [NSWindow] = []) {
            for _ in 0..<6 {
                for host in [host] + hosts { host.contentView?.layoutSubtreeIfNeeded() }
                _ = CFRunLoopRunInMode(.defaultMode, 0, false)
            }
        }

        /// The update the change brings, and nothing after it.
        private func firstUpdate(_ host: NSWindow? = nil) {
            (host ?? self.host).contentView?.layoutSubtreeIfNeeded()
        }

        private func rows(of chat: String, at size: DynamicTypeSize) -> Int {
            (0..<Self.rows).count { log.sizes["\(chat) \($0)"] == size }
        }

        private static func scrollViews(in host: NSWindow) -> [TranscriptScrollView] {
            func find(_ view: NSView) -> [TranscriptScrollView] {
                (view as? TranscriptScrollView).map { [$0] } ?? view.subviews.flatMap(find)
            }
            return host.contentView.map(find) ?? []
        }

        private func shown(in host: NSWindow? = nil) throws -> TranscriptScrollView {
            let shown = Self.scrollViews(in: host ?? self.host).first { $0.isShown }
            return try #require(shown)
        }

        /// The rows in sight, by the conversation's own count.
        private func inSight(_ scroll: TranscriptScrollView) -> [Int] {
            (scroll.anchor?.distances(of: 0..<Self.rows, sight: nil) ?? []).filter { $0.screens == 0 }.map(\.row)
        }

        /// Moves the conversation as a trackpad does, in one move: the reader's, which it doesn't
        /// undo to follow its end.
        static func move(_ scroll: TranscriptScrollView, to offset: CGFloat) {
            let clip = scroll.contentView
            scroll.scrollingByHand(true)
            clip.setBoundsOrigin(NSPoint(x: 0, y: clip.bounds.minY + offset - scroll.viewport.offset))
            scroll.reflectScrolledClipView(clip)
            scroll.scrollingByHand(false)
        }

        private func move(_ scroll: TranscriptScrollView, to offset: CGFloat) { Self.move(scroll, to: offset) }

        @Test func aZoomTouchesNoRowOfAKeptChatBeforeItsFrame() {
            log.bodies = [:]
            window.zoom = .xLarge
            firstUpdate()
            #expect(log.bodies(of: "atlas") == 0)
            #expect(log.bodies(of: "finch") == 0)
            // The rows in sight are at the new zoom; not every row is.
            #expect(rows(of: "forge", at: .xLarge) > 0)
            #expect(rows(of: "forge", at: .xLarge) < Self.rows)
            // Nor after: a kept chat waits to be shown.
            settle()
            StagedZoomTests.catchUp.catchUp()
            settle()
            #expect(log.bodies(of: "atlas") == 0)
            #expect(log.bodies(of: "finch") == 0)
        }

        @Test func quickStepsLayOutOnlyWhatsInSightForEach() throws {
            log.bodies = [:]
            var inSight: [Int] = []
            for zoom in [DynamicTypeSize.xLarge, .xxLarge, .xxxLarge] {
                window.zoom = zoom
                settle()
                inSight.append(rows(of: "forge", at: zoom))
            }
            StagedZoomTests.catchUp.catchUp()
            settle()
            let caughtUp = rows(of: "forge", at: .xxxLarge)
            #expect(caughtUp < Self.rows)
            // The rows near sight once at each zoom, and those near it once more as it caught up:
            // fewer than one layout of the chat.
            #expect(log.bodies(of: "forge") <= inSight.reduce(0, +) + caughtUp)
            for chat in ["atlas", "finch"] { #expect(log.bodies(of: chat) == 0, "\(chat)") }
        }

        @Test func theRowsNearSightCatchUpOnceZoomingStops() throws {
            window.zoom = .xLarge
            settle()
            let first = rows(of: "forge", at: .xLarge)
            StagedZoomTests.catchUp.catchUp()
            settle()
            let scroll = try shown()
            let held = try #require(scroll.zoomStage)
            #expect(rows(of: "forge", at: .xLarge) > first)
            // Every row within reach, and none farther.
            let distances = try #require(scroll.anchor).distances(of: 0..<Self.rows, sight: nil)
            for (row, screens) in distances {
                let screens = screens ?? .infinity
                let caughtUp = log.sizes["forge \(row)"] == .xLarge
                if screens <= ZoomCatchUp.reach { #expect(caughtUp, "row \(row), \(screens) screens away") }
                if screens > ZoomCatchUp.reach + 0.5 { #expect(!caughtUp, "row \(row), \(screens) screens away") }
            }
            #expect(held.heldCount > 0)
        }

        @Test func aHeldRowScrolledIntoSightIsAtTheNewZoomAndWidth() throws {
            window.zoom = .xxLarge
            settle()
            StagedZoomTests.catchUp.catchUp()
            settle()
            let scroll = try shown()
            #expect(log.sizes["forge 0"] == .large)
            let column = try #require(log.widths["forge \(Self.rows - 1)"])
            // To the top, in one move, and the one update it brings.
            move(scroll, to: 0)
            firstUpdate()
            let rows = inSight(scroll)
            #expect(rows.contains(0))
            for row in rows {
                #expect(log.sizes["forge \(row)"] == .xxLarge, "row \(row)")
                #expect(log.widths["forge \(row)"] == column, "row \(row)")
            }
            // And a screen at a time back down: each row in sight as it's drawn.
            var offset: CGFloat = 0
            while offset < scroll.viewport.contentHeight - scroll.viewport.height {
                offset += scroll.viewport.height / 2
                move(scroll, to: offset)
                firstUpdate()
                for row in inSight(scroll) { #expect(log.sizes["forge \(row)"] == .xxLarge, "row \(row)") }
            }
            settle()
            #expect(self.rows(of: "forge", at: .xxLarge) == Self.rows)
            #expect(scroll.zoomStage?.heldCount == 0)
        }

        /// ⌘+ then ⌘−, and the catch-up: the rows the first step laid out near sight, which
        /// the second holds where they aren't near it any more, are within its reach.
        @Test func outAndBackLeavesNothingHeld() throws {
            window.zoom = .xLarge
            settle()
            window.zoom = .large
            settle()
            StagedZoomTests.catchUp.catchUp()
            settle()
            #expect(rows(of: "forge", at: .large) == Self.rows)
            #expect(try shown().zoomStage?.heldCount == 0)
            #expect(window.zooms.heldCount(at: .large) == 0)
            #expect(Set(log.widths.filter { $0.key.hasPrefix("forge ") }.values).count == 1)
        }

        @Test func aReloadLetsGoOfEveryRow() throws {
            window.zoom = .xLarge
            settle()
            #expect(rows(of: "forge", at: .xLarge) < Self.rows)
            window.reload += 1
            settle()
            #expect(rows(of: "forge", at: .xLarge) == Self.rows)
            #expect(try shown().zoomStage?.heldCount == 0)
        }

        @Test func anotherColumnWidthLetsGoOfEveryRow() throws {
            window.zoom = .xLarge
            settle()
            StagedZoomTests.catchUp.catchUp()
            settle()
            #expect(rows(of: "forge", at: .xLarge) < Self.rows)
            // Narrower than the column, as a side panel or a resize makes it.
            host.setContentSize(NSSize(width: 600, height: 500))
            settle()
            #expect(rows(of: "forge", at: .xLarge) == Self.rows)
            #expect(try shown().zoomStage?.heldCount == 0)
            let widths = Set((0..<Self.rows).compactMap { log.widths["forge \($0)"] })
            #expect(widths.count == 1)
        }

        @Test func twoWindowsOfOneChatEachLetGoAsTheyScroll() throws {
            let other = Self.host(width: 900)
            other.contentView = NSHostingView(rootView: Other(window: window, log: log))
            settle([other])
            window.zoom = .xLarge
            settle([other])
            let main = try shown(), second = try shown(in: other)
            #expect(rows(of: "forge", at: .xLarge) < Self.rows)
            #expect(rows(of: "other forge", at: .xLarge) < Self.rows)
            // The other window's chat goes to its top; the main one's stays at its end.
            move(second, to: 0)
            firstUpdate(other)
            for row in inSight(second) { #expect(log.sizes["other forge \(row)"] == .xLarge, "row \(row)") }
            #expect(log.sizes["forge 0"] == .large)
            for row in inSight(main) { #expect(log.sizes["forge \(row)"] == .xLarge, "row \(row)") }
            other.contentView = nil
        }

        @Test func aKeptChatShownIsAtTheNewZoomWhereItShows() throws {
            window.zoom = .xLarge
            settle()
            #expect(rows(of: "atlas", at: .xLarge) == 0)
            window.shown = "atlas"
            window.sights.show("atlas", of: window.kept)
            firstUpdate()
            // What it shows: its end, where a conversation opens.
            let scroll = try shown()
            let rows = inSight(scroll)
            #expect(rows.contains(Self.rows - 1))
            for row in rows { #expect(log.sizes["atlas \(row)"] == .xLarge, "row \(row)") }
            #expect(self.rows(of: "atlas", at: .xLarge) < Self.rows)
        }

        /// A kept chat left at its end at 150 %, shown again after ⌘0 and ⌘− twice (80 %): its
        /// rows shrink to about half, so rows held beyond half a screen come into sight, at its
        /// first frame, with nothing moving to let them go.
        @Test func aKeptChatShownAfterStepsDownIsAtTheZoomEverywhereInSight() throws {
            window.zoom = .xxxLarge
            settle()
            window.shown = "atlas"
            window.sights.show("atlas", of: window.kept)
            settle()
            Self.catchUp.catchUp()
            settle()
            window.shown = "forge"
            window.sights.show("forge", of: window.kept)
            settle()
            for zoom in [DynamicTypeSize.large, .small, .xSmall] {
                window.zoom = zoom
                settle()
            }
            // In the window's order: forge, atlas, finch.
            let atlas = Self.scrollViews(in: host)[1]
            atlas.zoomStage?.builtHeld = []
            window.shown = "atlas"
            window.sights.show("atlas", of: window.kept)
            settle()
            let scroll = try shown()
            #expect(scroll === atlas)
            let rows = inSight(scroll)
            #expect(rows.count > 12)
            for row in rows { #expect(log.sizes["atlas \(row)"] == .xSmall, "row \(row)") }
            // None of them was built at 150 % on the way: not even for a frame.
            let built = Set(atlas.zoomStage?.builtHeld ?? [])
            #expect(built.isDisjoint(with: rows), "built held in sight: \(built.intersection(rows).sorted())")
        }
    }
#endif
