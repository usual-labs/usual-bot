import HermesKit
import QuartzCore
import SwiftUI

/// Mac: a zoom (⌘+, ⌘−, ⌘0) reaches the rows in sight first. A conversation's stack isn't lazy,
/// so each of its rows is built and measured again for a new text size, and so is every row of
/// the chats kept out of sight (`RecentChats`): a press held the window for a second before it
/// showed anything. Now the rows in sight, and half a screen around them, take the new zoom in
/// the frame the press asked for. The rest keep the zoom and width they were laid out at until
/// `ZoomCatchUp` lets them go, a few at a time after the frame: the conversation on screen
/// first, nearest what's in sight first, then the kept ones, one at a time. A kept chat shown
/// before its turn has the rows it shows let go as it appears. The row at the top of what's in
/// sight stays where it is as the rest change height (`RowAnchor`).
///
/// iPhone has no zoom.
struct StagedZoom: ViewModifier {
    let row: Int
    #if os(macOS)
        @Environment(\.zoomStage) private var stage
        @Environment(\.windowZoom) private var zoom
        @Environment(\.conversationSight) private var sight
    #endif

    func body(content: Content) -> some View {
        #if os(macOS)
            let held = stage?.held(row, at: zoom) { sight.isShown }
            HeldRowWidth(width: held?.width) {
                content.modifier(AtZoom(zoom: zoom, held: held?.size))
            }
        #else
            content
        #endif
    }
}

#if os(macOS)
    extension EnvironmentValues {
        /// The conversation's rows' zooms (`StagedZoom`); `nil` outside a conversation.
        @Entry var zoomStage: ZoomStage? = nil
    }

    /// What's inside at `held`, an earlier zoom than the window's `zoom`, or at the window's with
    /// none. Only the values the window's zoom set (`appPreferences`): one set nearer stays.
    struct AtZoom: ViewModifier {
        let zoom: DynamicTypeSize
        let held: DynamicTypeSize?

        func body(content: Content) -> some View {
            let zoom = zoom
            let held = held
            content
                .transformEnvironment(\.dynamicTypeSize) { if let held, $0 == zoom { $0 = held } }
                .transformEnvironment(\.windowZoom) { if let held, $0 == zoom { $0 = held } }
                .transformEnvironment(\.font) {
                    if let held, $0 == Zoom.defaultFont(zoom) { $0 = Zoom.defaultFont(held) }
                }
                .transformEnvironment(\.messageTextSize) {
                    if let held, $0 == Theme.scaled(Theme.messageSize, for: zoom) {
                        $0 = Theme.scaled(Theme.messageSize, for: held)
                    }
                }
        }
    }

    /// What `ZoomCatchUp` lets go of, a part at a time.
    @MainActor protocol ZoomHolding: AnyObject {
        /// Parts still held.
        var heldCount: Int { get }
        /// On screen: let go before the rest.
        var onScreen: Bool { get }
        /// Lets `count` parts go; `false` once none are held.
        func letGo(_ count: Int) -> Bool
    }

    /// The chats kept out of sight (`RecentChats`) at the zoom they were laid out at, until
    /// `ZoomCatchUp` lets them go, one at a time once the conversation on screen has caught up.
    /// Held whole: their views take no part in the zoom's first update, or in the slices of the
    /// chat on screen. Once let go, a chat's rows catch up as the one on screen's do
    /// (`ZoomStage`). One for a pane's kept chats.
    @MainActor @Observable final class KeptZooms: ZoomHolding {
        /// The zoom each kept chat was last laid out at.
        @ObservationIgnored private var laidAt: [Contact.ID: DynamicTypeSize] = [:]
        @ObservationIgnored private var zoom: DynamicTypeSize?
        private var releases = 0

        /// The zoom a kept chat is held at, or `nil` for the window's. The chat on screen never is.
        func held(_ chat: Contact.ID, shown: Bool, at zoom: DynamicTypeSize) -> DynamicTypeSize? {
            if self.zoom != zoom {
                self.zoom = zoom
                if laidAt.values.contains(where: { $0 != zoom }) { ZoomCatchUp.add(self, zoomed: true) }
            }
            guard !shown, let laid = laidAt[chat], laid != zoom else {
                laidAt[chat] = zoom
                return nil
            }
            _ = releases
            return laid
        }

        var heldCount: Int { laidAt.count { $0.value != zoom } }
        var onScreen: Bool { false }

        /// Lets one chat go; its rows then wait their turn.
        func letGo(_ count: Int) -> Bool {
            guard let zoom, let chat = laidAt.first(where: { $0.value != zoom })?.key else { return false }
            laidAt[chat] = zoom
            releases += 1
            return heldCount > 0
        }

        /// Forgets chats no longer kept.
        func keep(_ chats: [Contact.ID]) {
            laidAt = laidAt.filter { chats.contains($0.key) }
        }
    }

    /// Offers its row the width it was laid out at while it's held at an earlier zoom (the
    /// column's width grows with the zoom), and takes the room it's offered either way.
    private struct HeldRowWidth: Layout {
        let width: CGFloat?

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            guard let width else { return subviews.first?.sizeThatFits(proposal) ?? .zero }
            let size =
                subviews.first?.sizeThatFits(ProposedViewSize(width: width, height: proposal.height)) ?? .zero
            return CGSize(width: proposal.width ?? size.width, height: size.height)
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            guard let width else {
                subviews.first?.place(at: bounds.origin, anchor: .topLeading, proposal: proposal)
                return
            }
            subviews.first?.place(
                at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(width: width, height: bounds.height))
        }
    }

    /// One conversation's rows held at an earlier zoom (`StagedZoom`). Worked out as the rows'
    /// bodies ask, in the update that brings the zoom, from where the rows were last placed
    /// (`RowAnchor`): nothing else runs between the press and that update.
    @MainActor final class ZoomStage: ZoomHolding {
        struct Held: Equatable {
            let size: DynamicTypeSize
            /// The width the row was laid out at; `nil` when the stack hadn't said.
            let width: CGFloat?
        }

        @ObservationIgnored private let anchor: RowAnchor
        @ObservationIgnored private let isShown: () -> Bool
        /// The zoom of the rows not held; `nil` before the first row asks.
        @ObservationIgnored private var laidAt: DynamicTypeSize?
        @ObservationIgnored private var held: [Int: Held] = [:]
        /// Whether the conversation was on screen when the rows last asked.
        @ObservationIgnored private var wasShown = false
        /// One for each held row, read by it alone: letting a few rows go runs only their bodies.
        private var signals: [Int: RowSignal] = [:]

        @MainActor @Observable final class RowSignal {
            var releases = 0
        }

        init(anchor: RowAnchor, isShown: @escaping () -> Bool) {
            self.anchor = anchor
            self.isShown = isShown
        }

        /// The zoom and width `row` is held at, or `nil` to take the window's. `shown` reads
        /// whether the conversation is on screen, only while rows are held: it changes with
        /// every switch, and no row needs to hear of one otherwise.
        func held(_ row: Int, at zoom: DynamicTypeSize, shown: () -> Bool) -> Held? {
            follow(zoom)
            guard held[row] != nil else { return nil }
            let shownNow = shown()
            if shownNow, !wasShown { letGoNearSight() }
            wasShown = shownNow
            guard let hold = held[row] else { return nil }
            let signal = signals[row] ?? RowSignal()
            signals[row] = signal
            _ = signal.releases
            return hold
        }

        /// Rows still held, for `ZoomCatchUp` and tests.
        var heldCount: Int { held.count }

        /// Whether the conversation is on screen now, for `ZoomCatchUp`'s order.
        var onScreen: Bool { isShown() }

        /// Holds every row laid out at another zoom than `zoom`, but those in sight.
        private func follow(_ zoom: DynamicTypeSize) {
            guard let laidAt else {
                laidAt = zoom
                return
            }
            guard zoom != laidAt else { return }
            let (rows, width) = anchor.laidOut()
            for row in rows where held[row] == nil { held[row] = Held(size: laidAt, width: width) }
            // Back to a zoom some rows are still held at: they have it already.
            for (row, hold) in held where hold.size == zoom {
                held[row] = nil
                signals[row] = nil
            }
            self.laidAt = zoom
            wasShown = isShown()
            if wasShown { letGoNearSight() }
            // On screen, it's a zoom just made; out of sight, a kept chat let go.
            if !held.isEmpty { ZoomCatchUp.add(self, zoomed: wasShown) }
        }

        /// The rows in sight and half a screen around them: a smaller zoom brings rows from
        /// below into sight, and a conversation at its end moves to keep its end there.
        private func letGoNearSight() {
            let margin = anchor.sightHeight / 2
            for (row, distance) in anchor.byDistance(margin: margin) where distance == 0 { release(row) }
        }

        /// Lets the `count` rows nearest what's in sight take the window's zoom. `false` once
        /// none are held.
        func letGo(_ count: Int) -> Bool {
            guard !held.isEmpty else { return false }
            var left = count
            for (row, _) in anchor.byDistance() where held[row] != nil {
                release(row)
                left -= 1
                if left == 0 { break }
            }
            // Rows held that aren't laid out any more (an earlier page let go).
            if left > 0 { for row in Array(held.keys) { release(row) } }
            return !held.isEmpty
        }

        private func release(_ row: Int) {
            guard held.removeValue(forKey: row) != nil else { return }
            signals.removeValue(forKey: row)?.releases += 1
        }
    }

    /// Lets the rows held at an earlier zoom (`ZoomStage`) take the window's, a few at a time,
    /// once zooming has stopped for a moment: quick presses lay out only what's in sight for each.
    @MainActor enum ZoomCatchUp {
        /// How long after the last zoom it starts.
        static var delay: Duration = .milliseconds(300)
        /// What one slice may cost the main thread, as near as the last one tells. Each slice
        /// also lays out the whole conversation again, whatever it lets go (tens of milliseconds
        /// in a Debug build), so a slice is never fewer than `fewest` rows.
        static let budget: CFTimeInterval = 0.04
        static let fewest = 4
        private static var stages: [any ZoomHolding] = []
        private static var task: Task<Void, Never>?

        /// `zoomed`: a zoom was just made, so it all waits for zooming to stop again.
        static func add(_ stage: any ZoomHolding, zoomed: Bool) {
            if !stages.contains(where: { $0 === stage }) { stages.append(stage) }
            guard zoomed || task == nil else { return }
            task?.cancel()
            runs += 1
            let run = runs
            task = Task {
                await self.run(after: zoomed ? delay : .zero)
                if runs == run { task = nil }
            }
        }

        private static var runs = 0

        /// Stages waiting, for tests.
        static var waiting: Int { stages.count }

        private static func run(after wait: Duration) async {
            if wait > .zero { try? await Task.sleep(for: wait) }
            var count = fewest
            while !Task.isCancelled, let stage = next() {
                let start = CACurrentMediaTime()
                let more = stage.letGo(count)
                if !more { stages.removeAll { $0 === stage } }
                // The slice's update runs before the main thread gets back here.
                try? await Task.sleep(for: .milliseconds(1))
                let took = max(CACurrentMediaTime() - start, 0.001)
                count = min(max(Int(Double(count) * budget / took), fewest), 64)
            }
        }

        /// The conversation on screen first, then a kept one let go already, in the order they
        /// asked, then the next kept chat to let go.
        private static func next() -> (any ZoomHolding)? {
            stages.removeAll { $0.heldCount == 0 }
            return stages.first(where: \.onScreen) ?? stages.first { $0 is ZoomStage } ?? stages.first
        }

        /// Tests: lets every row go now.
        static func finish() {
            task?.cancel()
            task = nil
            runs += 1
            while let stage = next() {
                while stage.letGo(.max) {}
                stages.removeAll { $0 === stage }
            }
        }
    }
#endif
