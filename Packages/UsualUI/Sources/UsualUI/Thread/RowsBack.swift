import CoreGraphics

/// How many screens of earlier messages stay built while the reader is at the end, on the Mac.
///
/// Earlier messages are built until `reach` screens are above the fold (`ConversationScrollState.nearsTop`).
/// Rows are given back only once more than `reach + 2` screens are above, and then only down to
/// `reach + 1`. The two-screen gap is wider than one spare lot of tall rows can overshoot, so a
/// refill has nothing to drop and a drop has nothing to refill. The count of built rows then
/// follows the rows' heights, not a fixed number of items.
enum RowsBack {
    /// Screens left above the fold after a drop, a return to the end, or a kept chat hidden there.
    static func kept(reach: CGFloat) -> CGFloat { reach + 1 }

    /// Screens above the fold before a chat left at its end gives rows back.
    static func drop(reach: CGFloat) -> CGFloat { reach + 2 }

    /// The first built row to keep. `rows` are the built rows from the top, each with the bottom
    /// of its laid-out frame, in the same coordinates as `fold` (the top of what's in sight).
    /// A row stays when any of it is within `screens` above the fold, or on screen. `nil` when
    /// nothing laid out should go, or when every row would.
    static func firstKept(
        rows: [(id: Int, bottom: CGFloat)], fold: CGFloat, screen: CGFloat, screens: CGFloat
    ) -> Int? {
        guard screen > 0, let first = rows.first else { return nil }
        let line = fold - screens * screen
        // A row stays when any of it is below the keep line. The row that crosses the fold
        // has its bottom below the fold, so it stays too.
        guard let kept = rows.first(where: { $0.bottom > line }) else { return nil }
        return kept.id == first.id ? nil : kept.id
    }
}
