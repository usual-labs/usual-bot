import Foundation

/// Temporary: `--log-new-line` (Debug) logs where a chat opening at its NEW line lands, with the
/// time, to check the first frame on screen. Take this out, with `DemoReload`, once that's seen.
enum NewLineLog {
    /// Makes `change` to `state`, then logs the state it left and the move it asked for.
    static func note(
        _ event: String, _ state: inout ConversationScrollState,
        _ change: (inout ConversationScrollState) -> CGFloat?
    ) -> CGFloat? {
        let move = change(&state)
        #if DEBUG
            if enabled {
                let viewport =
                    state.viewport.map { "offset \($0.offset) end \($0.end) height \($0.height)" } ?? "no viewport"
                let line = state.lineTop.map { "\($0)" } ?? "none"
                let moved = move.map { "\($0)" } ?? "none"
                print(
                    "[new-line] \(Date.now.timeIntervalSince1970) \(event): line \(line), \(viewport), "
                        + "seeks \(state.seeksLine), rests \(state.restsAtLine), "
                        + "landing \(state.isLandingAtLine), follows end \(state.followsEnd), move \(moved)")
            }
        #endif
        return move
    }

    #if DEBUG
        private static let enabled = ProcessInfo.processInfo.arguments.contains("--log-new-line")
    #endif
}
