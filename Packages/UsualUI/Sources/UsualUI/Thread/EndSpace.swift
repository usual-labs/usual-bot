import Synchronization

/// Between a conversation and the space `GrowsOnly` keeps at its end: whether the chat is on
/// screen, which the layout reads, and whether space is being kept, which the layout writes. A
/// layout can run off the main thread (`RowAnchor`), so it's behind a lock.
final class EndSpace: Sendable {
    private struct State {
        var shown = true
        var keeping = false
    }

    private let state = Mutex(State())

    /// The chat went out of sight. `true` when space is kept at its end, which the conversation
    /// then lets go of: otherwise a switch away needn't update it at all.
    func hide() -> Bool {
        state.withLock {
            $0.shown = false
            return $0.keeping
        }
    }

    func show() { state.withLock { $0.shown = true } }

    /// For the layout.
    var isShown: Bool { state.withLock { $0.shown } }

    /// The layout placed the conversation, keeping space at its end or not.
    func placed(keeping: Bool) { state.withLock { $0.keeping = keeping } }
}
