#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A row of several views (a date over a message, the cards at a chat's end) is laid out as
    /// they are, one under the next, with or without a zoom held (`StagedZoom`).
    @MainActor @Suite(.serialized) struct StagedZoomLayoutTests {
        @MainActor final class Frames {
            var frames: [String: CGRect] = [:]
        }

        struct Part: View {
            let name: String
            let frames: Frames
            @Environment(\.dynamicTypeSize) private var size

            var body: some View {
                Color.gray
                    .frame(height: 20 * Zoom.factor(size))
                    .onGeometryChange(for: CGRect.self) {
                        $0.frame(in: .global)
                    } action: {
                        frames.frames[name] = $0
                    }
            }
        }

        struct Rows: View {
            let frames: Frames
            let zoom: DynamicTypeSize

            var body: some View {
                ConversationScroll {
                    ForEach(0..<6, id: \.self) { row in
                        Group {
                            Part(name: "\(row) a", frames: frames)
                            if row.isMultiple(of: 2) { Part(name: "\(row) b", frames: frames) }
                            Part(name: "\(row) c", frames: frames)
                        }
                        .row(of: row)
                    }
                }
                .environment(\.messageTextSize, Theme.scaled(Theme.messageSize, for: zoom))
                .dynamicTypeSize(zoom)
                .environment(\.windowZoom, zoom)
            }
        }

        /// No two of these overlap.
        static func expectApart(_ frames: [String: CGRect], sourceLocation: SourceLocation = #_sourceLocation) {
            let all = frames.sorted { $0.value.minY < $1.value.minY }
            for (index, one) in all.enumerated() {
                for other in all[(index + 1)...] where other.value.minY < one.value.maxY {
                    #expect(
                        !one.value.insetBy(dx: 0.5, dy: 0.5).intersects(other.value.insetBy(dx: 0.5, dy: 0.5)),
                        "\(one.key) \(one.value) over \(other.key) \(other.value)", sourceLocation: sourceLocation)
                }
            }
        }

        static func host(_ view: some View, width: CGFloat = 1100) -> NSWindow {
            let host = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 700), styleMask: [.titled], backing: .buffered,
                defer: false)
            host.isReleasedWhenClosed = false
            host.contentView = NSHostingView(rootView: view)
            settle(host)
            return host
        }

        /// Lays out and lets the main loop run what's waiting, without waiting for anything.
        static func settle(_ host: NSWindow) {
            for _ in 0..<6 {
                host.contentView?.layoutSubtreeIfNeeded()
                _ = CFRunLoopRunInMode(.defaultMode, 0, false)
            }
        }

        @Test(arguments: [DynamicTypeSize.large, .xLarge])
        func aRowOfSeveralViewsLaysThemOneUnderTheNext(zoom: DynamicTypeSize) {
            let frames = Frames()
            let host = Self.host(Rows(frames: frames, zoom: .large), width: 400)
            if zoom != .large {
                host.contentView = NSHostingView(rootView: Rows(frames: frames, zoom: zoom))
                Self.settle(host)
            }
            #expect(frames.frames.count == 15)
            Self.expectApart(frames.frames)
        }

        // MARK: The demo's chats

        @MainActor @Observable final class Zoomed {
            var zoom: DynamicTypeSize = .large
        }

        /// A demo chat or room as the window shows it, at the window's zoom.
        struct Demo: View {
            let model: AppModel
            let contact: Contact
            let zoomed: Zoomed

            var body: some View {
                Group {
                    if let room = model.room(for: contact) {
                        RoomPane(contact: contact, members: [], room: room, agents: [:])
                    } else {
                        TranscriptView(thread: model.thread(for: contact), agentName: contact.name)
                    }
                }
                .environment(\.messageTextSize, Theme.scaled(Theme.messageSize, for: zoomed.zoom))
                .dynamicTypeSize(zoomed.zoom)
                .font(Zoom.defaultFont(zoomed.zoom))
                .environment(\.windowZoom, zoomed.zoom)
            }
        }

        private static func scrollView(in host: NSWindow) -> TranscriptScrollView? {
            func find(_ view: NSView) -> [TranscriptScrollView] {
                (view as? TranscriptScrollView).map { [$0] } ?? view.subviews.flatMap(find)
            }
            return host.contentView.flatMap { find($0).first }
        }

        /// The text views a message draws its words in, in the window's space.
        private static func texts(in host: NSWindow) -> [CGRect] {
            func find(_ view: NSView) -> [NSView] {
                (view is SelectableTextView ? [view] : []) + view.subviews.flatMap(find)
            }
            return (host.contentView.map(find) ?? []).filter { !$0.isHiddenOrHasHiddenAncestor }
                .map { $0.convert($0.bounds, to: nil) }.filter { $0.width > 0 && $0.height > 0 }
        }

        /// Each row's height, by the message it shows, as the stack last placed them.
        private static func heights(_ scroll: TranscriptScrollView) -> [Int: CGFloat] {
            var heights: [Int: CGFloat] = [:]
            for (row, frame) in scroll.anchor?.frames ?? [] {
                if let row { heights[row, default: 0] += frame.height }
            }
            return heights
        }

        /// Zoom steps, the catch-up, and a scroll to the top and back, a half screen at a time:
        /// nothing drawn over anything else, and every row as tall as a fresh layout at that zoom
        /// makes it.
        @Test(arguments: ["atlas", "forge", "scribe", "room"])
        func theDemosChatsAreLaidOutAsAFreshLayoutWouldBe(chat: String) throws {
            let model = AppModel.demo()
            let contact = try #require(
                model.contacts.first { chat == "room" ? model.room(for: $0) != nil : $0.id == chat })
            let zoomed = Zoomed()
            let host = Self.host(Demo(model: model, contact: contact, zoomed: zoomed))
            let scroll = try #require(Self.scrollView(in: host))
            for zoom in [DynamicTypeSize.xLarge, .xxLarge, .xLarge] {
                zoomed.zoom = zoom
                Self.settle(host)
            }
            ZoomCatchUp.catchUp()
            Self.settle(host)
            for offset in stride(from: scroll.viewport.offset, through: 0, by: -scroll.viewport.height / 2) + [0] {
                StagedZoomTests.move(scroll, to: offset)
                Self.settle(host)
                Self.expectApart(
                    Dictionary(
                        uniqueKeysWithValues: Self.texts(in: host).enumerated().map {
                            ("text \($0.offset)", $0.element)
                        }))
            }
            StagedZoomTests.move(scroll, to: scroll.viewport.contentHeight - scroll.viewport.height)
            Self.settle(host)
            let frames = scroll.anchor?.frames ?? []
            #expect(!frames.isEmpty)
            Self.expectApart(
                Dictionary(
                    uniqueKeysWithValues: frames.enumerated().map {
                        ("\($0.element.row ?? -1) #\($0.offset)", $0.element.frame)
                    }))
            Self.expectApart(
                Dictionary(
                    uniqueKeysWithValues: Self.texts(in: host).enumerated().map { ("text \($0.offset)", $0.element) }))
            let staged = Self.heights(scroll)

            // The same chat, laid out at that zoom from the start.
            let fresh = Zoomed()
            fresh.zoom = .xLarge
            let other = Self.host(Demo(model: model, contact: contact, zoomed: fresh))
            let freshHeights = try #require(Self.scrollView(in: other).map(Self.heights))
            for (row, height) in freshHeights {
                guard let staged = staged[row] else { continue }
                #expect(abs(staged - height) < 0.5, "row \(row): \(staged) staged, \(height) fresh")
            }
            #expect(Set(staged.keys).intersection(freshHeights.keys).count >= min(staged.count, freshHeights.count) - 1)
            host.contentView = nil
            other.contentView = nil
        }
    }
#endif
