#if os(macOS)
    import SwiftUI

    /// How a conversation reaches its scroll view, as `ScrollPosition` and `ScrollViewProxy`
    /// reach SwiftUI's.
    @MainActor final class TranscriptScrollLink {
        weak var view: TranscriptScrollView?
        /// Where the conversation's rows are, for its stack to leave them there.
        nonisolated let anchor = RowAnchor()
        /// Which rows are still at an earlier zoom (`StagedZoom`).
        private(set) lazy var zoomStage: ZoomStage = {
            let stage = ZoomStage(anchor: anchor) { [weak self] in self?.isShown ?? false }
            // Told in a layout: the rows are let go in the main loop's next turn, after it.
            anchor.onColumnChange { [weak stage] in
                RunLoop.main.perform { MainActor.assumeIsolated { stage?.letGoAll() } }
            }
            return stage
        }()

        /// The space the rows take up changed, in the scroll view's content.
        func used(_ space: CGRect) { view?.used(space) }

        /// `false` for a chat kept out of sight.
        var isShown: Bool { view?.shown ?? false }

        /// The room an opening leaves above its row (`ConversationOpening.margin`).
        var openingMargin: CGFloat { view?.openingMargin ?? HeaderGlass.fade }

        /// Moves to an offset from the content's top.
        func scroll(to offset: CGFloat) { view?.scroll(toOffset: offset) }

        /// Brings a message to the middle. `false` while it isn't laid out (`JumpMarker`).
        func show(item: Int) -> Bool { view?.show(item: item) ?? false }

        /// The main thread is about to be busy for longer than a display refresh, building
        /// messages. A wheel's steady turn goes on meanwhile (`TranscriptWheel.carryOn`).
        func carryOn() { view?.carryOn() }
    }
#endif
