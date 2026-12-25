import CoreGraphics

/// How many screens of earlier messages stay built while the reader is at the end, on the Mac.
///
/// Earlier messages are built until `reach` screens are above the fold (`ConversationScrollState.nearsTop`).
/// Rows are given back only once more than `reach + 2` screens are above, and then only down to
/// `reach + 1`. What settles the two is that inequality: a drop leaves `reach + 1` screens, and
/// the refill runs only while fewer than `reach` are above, so the start stays put. A keep of
/// only `reach` leaves the screens above within one row of the refill line. The two-screen gap
/// only keeps one spare lot of tall rows from crossing the drop line.
enum RowsBack {
    /// Screens left above the fold after a drop, a return to the end, or a kept chat hidden there.
    static func kept(reach: CGFloat) -> CGFloat { reach + 1 }

    /// Screens above the fold before a chat left at its end gives rows back.
    static func drop(reach: CGFloat) -> CGFloat { reach + 2 }

    /// The first built row to keep. `rows` are the built rows from the top, each with the bottom
    /// of its laid-out frame, in the same coordinates as `fold` (the top of what's in sight).
    /// A row stays when any of it is within `screens` above the fold, or on screen, and so does
    /// `holding`, the row words are selected in: given back, its text view went and the selection
    /// and its Reply button with it. The window has one start, so the rows below it stay too.
    /// `nil` when nothing laid out should go, or when every row would.
    static func firstKept(
        rows: [(id: Int, bottom: CGFloat)], fold: CGFloat, screen: CGFloat, screens: CGFloat,
        holding: Int? = nil
    ) -> Int? {
        guard screen > 0, !rows.isEmpty else { return nil }
        let line = fold - screens * screen
        // A row stays when any of it is below the keep line. The row that crosses the fold
        // has its bottom below the fold, so it stays too.
        guard var kept = rows.firstIndex(where: { $0.bottom > line }) else { return nil }
        if let holding, let held = rows.firstIndex(where: { $0.id == holding }) { kept = min(kept, held) }
        return kept == 0 ? nil : rows[kept].id
    }
}

#if os(macOS)
    import SwiftUI

    extension RowsBack {
        /// What a drop that's due gives back once it runs.
        enum Ask {
            /// More than the drop screens are above the fold at the end. Not while hidden: a
            /// chat out of sight gave its rows back as it hid, and an arrival while it stays
            /// hidden mustn't drop the row its NEW line opens at.
            case above
            /// Back at the end, or hidden there: down to the kept screens, shown or not.
            case toKeptScreens
        }

        /// The rows' arrival spring (`ConversationScroll.messages`), and a frame. A drop in an
        /// update the spring is drawing moves the rows above with it.
        static let spring: TimeInterval = 0.36
    }

    /// The time a waiting drop goes by: the system's, or one a test turns by hand.
    @MainActor class RowsBackClock {
        /// Seconds since the system started.
        var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

        /// Returns after `seconds`, or as soon as the task is cancelled.
        func sleep(_ seconds: TimeInterval) async {
            try? await Task.sleep(for: .seconds(seconds))
        }

        static let system = RowsBackClock()
    }

    extension EnvironmentValues {
        /// `nil` for the system's.
        @Entry var rowsBackClock: RowsBackClock? = nil
    }
#endif
