#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A reply split around a table (`ReplyParts`, one right edge for its bubbles and cards) in a
    /// row held at the old zoom (`StagedZoom`), then let go.
    extension StagedZoomLayoutTests {
        @MainActor final class PartFrames {
            var byText: [String: [Int: CGRect]] = [:]

            func parts(_ marker: String) -> [CGRect] {
                guard let parts = byText.first(where: { $0.key.contains(marker) })?.value else { return [] }
                return parts.keys.sorted().compactMap { parts[$0] }
            }
        }

        /// Scrolls from the end up, a half screen at a time, until the reply with `marker` is in
        /// sight; its offset.
        static func show(_ marker: String, _ frames: PartFrames, _ scroll: TranscriptScrollView, _ host: NSWindow)
            -> CGFloat?
        {
            let bounds = CGRect(origin: .zero, size: host.contentView?.bounds.size ?? .zero)
            var offset = scroll.viewport.contentHeight - scroll.viewport.height
            while offset > -scroll.viewport.height {
                StagedZoomTests.move(scroll, to: max(offset, 0))
                settle(host)
                if let first = frames.parts(marker).first, bounds.contains(CGPoint(x: first.midX, y: first.minY + 1)) {
                    return scroll.viewport.offset
                }
                offset -= scroll.viewport.height / 2
            }
            return nil
        }

        /// The parts share one right edge, and each is as a fresh layout makes it: its size, and
        /// where it sits from the first.
        static func expectAsFresh(
            _ parts: [CGRect], _ fresh: [CGRect], _ what: String, sourceLocation: SourceLocation = #_sourceLocation
        ) {
            #expect(parts.count >= 2 && parts.count == fresh.count, "\(what): \(parts) \(fresh)")
            guard let first = parts.first, let freshFirst = fresh.first else { return }
            for part in parts {
                #expect(abs(part.maxX - first.maxX) < 0.5, "\(what): \(parts)", sourceLocation: sourceLocation)
            }
            for (mine, theirs) in zip(parts, fresh) {
                #expect(
                    abs(mine.width - theirs.width) < 0.5 && abs(mine.height - theirs.height) < 0.5
                        && abs((mine.minY - first.minY) - (theirs.minY - freshFirst.minY)) < 0.5
                        && abs((mine.minX - first.minX) - (theirs.minX - freshFirst.minX)) < 0.5,
                    "\(what): \(mine) held then let go, \(theirs) fresh", sourceLocation: sourceLocation)
            }
        }

        /// Atlas's reply and the room's, at 125 % and back at 100 %: away from them while the zoom
        /// steps, so their rows are held at the column's width at the old zoom (768 pt times it),
        /// then back to them, let go. Their bubbles and card end on one edge, as a fresh layout at
        /// that zoom lays them out.
        @Test(arguments: ["atlas", "room"])
        func aSplitReplyHeldThenLetGoHasOneEdgeAsAFreshLayout(chat: String) throws {
            let model = AppModel.demo()
            let contact = try #require(
                model.contacts.first { chat == "room" ? model.room(for: $0) != nil : $0.id == chat })
            let marker = chat == "room" ? "| Step | Who | State |" : "**Turbopuffer**"

            func open(at zoom: DynamicTypeSize, _ frames: PartFrames) -> (NSWindow, Zoomed) {
                let zoomed = Zoomed()
                zoomed.zoom = zoom
                let view = Demo(model: model, contact: contact, zoomed: zoomed)
                    .environment(\.replyPartFrames) { text, index, frame in
                        frames.byText[text, default: [:]][index] = frame
                    }
                // A short window, so a screen or two away is a few rows.
                return (Self.host(view, height: 320), zoomed)
            }

            let frames = PartFrames()
            let (host, zoomed) = open(at: .large, frames)
            let scroll = try #require(Self.scrollView(in: host))
            var at = try #require(Self.show(marker, frames, scroll, host))
            let atFirst = frames.parts(marker)
            var zoom = DynamicTypeSize.large

            for steps in [[DynamicTypeSize.xLarge, .xxLarge], [.xLarge, .large]] {
                let old = zoom
                let rows = Self.inSight(scroll)
                try #require(!rows.isEmpty)
                let before = frames.parts(marker)
                // Away from the reply's row, two and a half screens from its edge, down if there's
                // room: a row that near would take each step at once.
                let span = try #require(rows.compactMap { Self.frames(scroll)[$0] }.reduce(nil) { $0?.union($1) ?? $1 })
                let screen = scroll.viewport.height
                let below = span.maxY + screen * 2.5
                let away = below <= scroll.viewport.contentHeight - screen ? below : span.minY - screen * 3.5
                try #require(away >= 0, "\(chat) is too short to be away from its reply")
                StagedZoomTests.move(scroll, to: away)
                Self.settle(host)
                for step in steps {
                    zoomed.zoom = step
                    zoom = step
                    Self.settle(host)
                }
                let held = scroll.zoomStage?.heldRows ?? [:]
                for row in rows { #expect(held[row] == old, "row \(row) isn't held at \(old)") }
                // Each held row is offered the column's width at the zoom it's held at: rows that
                // came in sight at the step between are held at that one.
                let widths = scroll.anchor?.heldWidths(offered: scroll.anchor?.laidOut().width) ?? [:]
                #expect(!widths.isEmpty)
                for (row, width) in widths {
                    let heldAt = try #require(held[row], "row \(row) has a held width but isn't held")
                    // On whole points: the column at 110 % is 844.8, laid out at 845.
                    let column = Theme.columnWidth * Zoom.factor(heldAt)
                    #expect(abs(width - column) < 0.5, "row \(row) held at \(width), \(heldAt)")
                }
                for row in rows { #expect(widths[row] == Theme.columnWidth * Zoom.factor(old)) }
                #expect(scroll.anchor?.laidOut().width == Theme.columnWidth * Zoom.factor(zoom))

                // While held, it's as it was at the old zoom, one edge and all.
                Self.expectAsFresh(frames.parts(marker), before, "\(chat) held at \(old)")

                // Back to it, and the rest let go.
                StagedZoomTests.move(scroll, to: at)
                Self.settle(host)
                Self.catchUp.catchUp()
                Self.settle(host)
                // The rows above it took the zoom too, so it may have moved: find it again.
                at = try #require(Self.show(marker, frames, scroll, host))
                for row in rows { #expect(scroll.zoomStage?.heldRows[row] == nil, "row \(row) still held") }

                let parts = frames.parts(marker)
                if zoom == .large {
                    Self.expectAsFresh(parts, atFirst, "\(chat) back at 100 %")
                } else {
                    let freshFrames = PartFrames()
                    let (other, _) = open(at: zoom, freshFrames)
                    let otherScroll = try #require(Self.scrollView(in: other))
                    _ = try #require(Self.show(marker, freshFrames, otherScroll, other))
                    Self.expectAsFresh(parts, freshFrames.parts(marker), "\(chat) at \(zoom)")
                    other.contentView = nil
                }
            }
            host.contentView = nil
        }
    }
#endif
