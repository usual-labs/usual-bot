import HermesKit
import SwiftUI

/// Mac: a zoom (⌘+, ⌘−, ⌘0) reaches the rows in sight first. A conversation's stack isn't lazy,
/// so each of its rows is built and measured again for a new text size, and so is every row of
/// the chats kept out of sight (`RecentChats`): a press held the window for a second before it
/// showed anything. Now only the rows in sight, and half a screen around them, take the new zoom
/// in the frame the press asked for. The rest keep the zoom and width they were laid out at:
/// once zooming stops for a moment, the rows within a couple of screens of sight take it
/// (`ZoomCatchUp`), and the others as a scroll brings them near, a screen ahead of sight, in the
/// move that does. A chat kept out of sight stays as it was, whole, until it's shown, and then
/// the rows it shows take the new zoom as it appears. The row at the top of what's in sight
/// stays where it is as the rest change height (`RowAnchor`).
///
/// Each let-go lays the whole conversation out again, whatever it lets go: tens of milliseconds
/// in a Debug build, so it lets go of a lot at once, rarely, rather than a few rows often.
///
/// Environment only: a row of several views (a date over a message, the cards at a chat's end)
/// stays several, each laid out by the stack, which offers a held row the width it was laid out
/// at (`RowAnchor.heldWidths`). iPhone has no zoom.
struct StagedZoom: ViewModifier {
    let row: Int
    #if os(macOS)
        @Environment(\.zoomStage) private var stage
        @Environment(\.windowZoom) private var zoom
        @Environment(\.conversationSight) private var sight
        @Environment(\.zoomCatchUp) private var catchUp
    #endif

    func body(content: Content) -> some View {
        #if os(macOS)
            content.modifier(
                AtZoom(zoom: zoom, held: stage?.held(row, at: zoom, catchUp: catchUp ?? .shared) { sight.isShown }))
        #else
            content
        #endif
    }
}

#if os(macOS)
    extension EnvironmentValues {
        /// The conversation's rows' zooms (`StagedZoom`); `nil` outside a conversation.
        @Entry var zoomStage: ZoomStage? = nil
        /// What lets held rows go once zooming stops; `nil` for the app's (`ZoomCatchUp.shared`).
        /// Tests give each window their own, so suites running together don't let each other's go.
        @Entry var zoomCatchUp: ZoomCatchUp? = nil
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

    /// The chats kept out of sight (`RecentChats`) at the zoom they were laid out at, whole,
    /// until each is shown: their views take no part in a zoom's update. One for a pane's kept
    /// chats. Nothing here is observed: a chat is let go by being shown, which updates it anyway.
    @MainActor final class KeptZooms {
        /// The zoom each kept chat was last laid out at.
        private var laidAt: [Contact.ID: DynamicTypeSize] = [:]

        /// The zoom a kept chat is held at, or `nil` for the window's. The chat on screen never is.
        func held(_ chat: Contact.ID, shown: Bool, at zoom: DynamicTypeSize) -> DynamicTypeSize? {
            #if DEBUG
                if ZoomStage.isOff { return nil }
            #endif
            guard !shown, let laid = laidAt[chat], laid != zoom else {
                laidAt[chat] = zoom
                return nil
            }
            return laid
        }

        #if DEBUG
            /// Kept chats still at another zoom than `zoom`, for tests.
            func heldCount(at zoom: DynamicTypeSize) -> Int { laidAt.count { $0.value != zoom } }
        #endif

        /// Forgets chats no longer kept.
        func keep(_ chats: [Contact.ID]) {
            laidAt = laidAt.filter { chats.contains($0.key) }
        }
    }

    /// One conversation's rows held at an earlier zoom (`StagedZoom`). Worked out as the rows'
    /// bodies ask, in the update that brings the zoom, from where the rows were last placed
    /// (`RowAnchor`): nothing else runs between the press and that update. What the rows' bodies
    /// do here changes nothing they or others observe; a row is let go from outside an update
    /// (a scroll, `ZoomCatchUp`) by its own signal, so only its body runs again.
    @MainActor final class ZoomStage {
        private let anchor: RowAnchor
        private let isShown: () -> Bool
        /// The zoom of the rows not held; `nil` before the first row asks.
        private var laidAt: DynamicTypeSize?
        private var held: [Int: DynamicTypeSize] = [:]
        /// One for each held row, read by it alone: letting a few rows go runs only their bodies.
        private var signals: [Int: RowSignal] = [:]

        @MainActor @Observable final class RowSignal {
            var releases = 0
        }

        /// How near what's in sight a row is let go as it's built while the conversation is on
        /// screen, in screens: a smaller zoom brings rows from below into sight, and a
        /// conversation at its end moves to keep its end there.
        static let nearSight: CGFloat = 0.5

        /// `nearSight`, and the more a step down shrinks the rows: those that far below sight at
        /// `from` come into it at `to`. A kept chat shown after steps from 150 % down to 80 %
        /// shrinks to about half, and nothing would move to let in-sight rows go (`sightMoved`).
        static func nearSight(from: DynamicTypeSize, to: DynamicTypeSize) -> CGFloat {
            nearSight + max(Zoom.factor(from) / Zoom.factor(to) - 1, 0)
        }
        /// A move lets go of the held rows within `scrollReach` screens of sight once one is
        /// within `scrollAhead`, about to come into sight: few let-goes, each of a lot. Less than
        /// `nearSight`, so a conversation following its end as the zoom changes the rows'
        /// heights lets nothing more go.
        static let scrollAhead: CGFloat = 0.25
        static let scrollReach: CGFloat = 1.5

        #if DEBUG
            /// Benches: every row takes a zoom at once, as before it was staged.
            nonisolated(unsafe) static var isOff = false
        #endif

        /// The catch-up this conversation's window has (`zoomCatchUp`).
        private var catchUp = ZoomCatchUp.shared

        init(anchor: RowAnchor, isShown: @escaping () -> Bool) {
            self.anchor = anchor
            self.isShown = isShown
        }

        /// The zoom `row` is held at, or `nil` to take the window's. `shown` reads whether the
        /// conversation is on screen, only while rows are held: it changes with every switch,
        /// and a held row hears of one, to be let go as its chat is shown if it's near sight.
        func held(
            _ row: Int, at zoom: DynamicTypeSize, catchUp: ZoomCatchUp, shown: () -> Bool
        ) -> DynamicTypeSize? {
            #if DEBUG
                if Self.isOff { return nil }
            #endif
            self.catchUp = catchUp
            follow(zoom)
            guard let size = held[row] else { return nil }
            // A row the last layout didn't place is new to the stack, built whole anyway: a far
            // jump's window, a lot added below it, the newest page again (`TranscriptWindow`).
            let isShown = shown()
            switch anchor.isNear(row, screens: Self.nearSight(from: size, to: zoom)) {
            case nil:
                drop(row)
                return nil
            case true? where isShown:
                drop(row)
                return nil
            default: break
            }
            let signal = signals[row] ?? RowSignal()
            signals[row] = signal
            _ = signal.releases
            #if DEBUG
                builtHeld.append(row)
                if builtHeld.count > 400 { builtHeld.removeFirst(200) }
            #endif
            return size
        }

        /// Rows still held.
        var heldCount: Int { held.count }

        #if DEBUG
            /// Tests: the rows held, each at its zoom.
            var heldRows: [Int: DynamicTypeSize] { held }
            /// Tests: each row built at an earlier zoom than the window's, as it was built.
            var builtHeld: [Int] = []
        #endif

        /// Whether the conversation is on screen now, for `ZoomCatchUp`.
        var onScreen: Bool { isShown() }

        /// Holds every row laid out at another zoom than `zoom`.
        private func follow(_ zoom: DynamicTypeSize) {
            guard let laidAt else {
                laidAt = zoom
                return
            }
            guard zoom != laidAt else { return }
            let (rows, width) = anchor.laidOut()
            var widths: [Int: CGFloat] = [:]
            for row in rows where held[row] == nil {
                held[row] = laidAt
                widths[row] = width
            }
            anchor.hold(widths)
            FrameMark.afterCommit { [anchor] in anchor.settleColumn() }
            // Back to a zoom some rows are still held at: they have it already.
            for (row, size) in held where size == zoom { drop(row) }
            self.laidAt = zoom
            catchUp.wait(self)
        }

        /// Lets go of a row being built, which takes the window's zoom as it is.
        private func drop(_ row: Int) {
            held[row] = nil
            signals[row] = nil
            anchor.letGo([row])
        }

        /// Lets go of rows from outside an update: each one's body runs again.
        private func release(_ rows: some Sequence<Int>) {
            var gone: [Int] = []
            for row in rows where held.removeValue(forKey: row) != nil {
                gone.append(row)
                signals.removeValue(forKey: row)?.releases += 1
            }
            anchor.letGo(gone)
            guard !gone.isEmpty else { return }
            released = ContinuousClock.now
            #if DEBUG
                anchor.noteReleased(gone.count)
            #endif
        }

        /// Forgets rows gone from the stack: one built again is new to it, and isn't held.
        private func forget(_ rows: [Int]) {
            for row in rows {
                held[row] = nil
                signals[row] = nil
            }
            anchor.letGo(rows)
        }

        /// Of `distances`, the rows within `screens`, after forgetting those gone.
        private func within(_ screens: CGFloat, _ distances: [(row: Int, screens: CGFloat?)]) -> [Int] {
            forget(distances.filter { $0.screens == nil }.map(\.row))
            return distances.filter { ($0.screens ?? .infinity) <= screens }.map(\.row)
        }

        /// Lets go of the rows within `screens` of what's in sight.
        func letGo(within screens: CGFloat) {
            anchor.settleColumn()
            guard !held.isEmpty else { return }
            release(within(screens, anchor.distances(of: held.keys, sight: nil)))
        }

        /// When rows were last let go from outside an update.
        private var released: ContinuousClock.Instant?

        /// How long building later rows below a far jump's window (`ConversationScroll.addLater`)
        /// waits, so a scroll step doesn't lay the conversation out for a let-go and build a lot
        /// in one: `nil` when it needn't. A let-go can't wait, as the rows it lets go are about to
        /// come into sight; a lot is wanted only to have rows ready further down.
        func lotWait() -> Duration? {
            guard let released else { return nil }
            let wait = Self.lotGap - (ContinuousClock.now - released)
            return wait > .zero ? wait : nil
        }

        /// About two display refreshes: the let-go's own layout is drawn, then the lot is built.
        static let lotGap: Duration = .milliseconds(34)

        /// Lets go of every row: the rows were numbered again, or the column changed width.
        func letGoAll() { release(Array(held.keys)) }

        /// The conversation moved to `sight`, `height` tall: rows a screen from it are let go, in
        /// the move that brings them there, before they're drawn.
        func sightMoved(_ sight: CGFloat, height: CGFloat) {
            guard !held.isEmpty, height > 0, isShown() else { return }
            let distances = anchor.distances(of: held.keys, sight: (sight, height))
            let near = within(Self.scrollReach, distances)
            guard distances.contains(where: { ($0.screens ?? .infinity) <= Self.scrollAhead }) else { return }
            release(near)
        }
    }

    /// Lets the rows held at an earlier zoom (`ZoomStage`) near what's in sight take the window's
    /// once zooming has stopped for a moment: quick presses lay out only what's in sight for each.
    /// The conversations on screen only; the rest wait for a scroll, or to be shown.
    @MainActor final class ZoomCatchUp {
        /// The app's.
        static let shared = ZoomCatchUp()
        /// How long after the last zoom it starts.
        static let delay: Duration = .milliseconds(300)
        /// How far from what's in sight, in screens: what a reader is likely to scroll to next.
        static let reach: CGFloat = 1.5
        private var stages: [Weak] = []
        private var task: Task<Void, Never>?

        private struct Weak {
            weak var stage: ZoomStage?
        }

        /// A stage holds rows. Only noted: it's told from an update.
        func wait(_ stage: ZoomStage) {
            if !stages.contains(where: { $0.stage === stage }) { stages.append(Weak(stage: stage)) }
        }

        /// A zoom was just made (`Zoom.set`): the catch-up waits for zooming to stop again.
        static func zoomed() { shared.zoomed() }

        func zoomed() {
            task?.cancel()
            task = Task { [weak self] in
                try? await Task.sleep(for: Self.delay)
                guard !Task.isCancelled else { return }
                self?.catchUp()
            }
        }

        /// The catch-up itself, which tests run without the wait.
        func catchUp() {
            stages.removeAll { ($0.stage?.heldCount ?? 0) == 0 }
            for case let stage? in stages.map(\.stage) where stage.onScreen { stage.letGo(within: Self.reach) }
        }
    }
#endif
