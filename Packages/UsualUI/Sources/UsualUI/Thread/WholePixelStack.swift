import SwiftUI
import Synchronization

/// A conversation's rows, one under the next from the leading edge as in a `VStack`, each given
/// whole pixels of height, and each left where it is when rows come in above it.
///
/// A picture's height is its width over its shape, rarely a whole number, and every row under
/// it then sits a fraction of a pixel down, drawn at the nearest one. Earlier messages added
/// above (`TranscriptWindow`) bring another fraction, so some of the rows on screen rounded the
/// other way and moved a pixel against their neighbours, half a second after a chat opened.
///
/// A stack that starts at its top moves every row down for a row added above, and the scroll
/// view then moves as far the other way. Nothing on screen changes, but each message already
/// there was placed again, its views and layers moved and sent to the window server again:
/// the more of a chat was showing, the longer scrolling up through it stopped for each page.
/// With an `anchor`, the stack starts a long way down its own space (`RowAnchor.headroom`) and
/// the row at the top of what's in sight stays where it was put: rows above it go up from
/// there, into the room left, and rows below it go down. Its first subview may be a marker
/// (`usedSpace`), which it lays over the part the rows take up.
struct WholePixelStack: Layout {
    var spacing: CGFloat
    /// Pixels to a point (`displayScale`).
    var scale: CGFloat
    /// Room kept above the first row and under the last, inside the stack so the rows' space
    /// includes it.
    var padding: CGFloat = 0
    var anchor: RowAnchor? = nil

    /// Where rows this tall go, and how tall they are together.
    nonisolated static func place(_ heights: [CGFloat], spacing: CGFloat, scale: CGFloat) -> (
        tops: [CGFloat], height: CGFloat
    ) {
        let scale = max(scale, 1)
        var tops: [CGFloat] = []
        var y: CGFloat = 0
        for height in heights {
            tops.append(y)
            y += (height * scale).rounded(.up) / scale + spacing
        }
        return (tops, heights.isEmpty ? 0 : y - spacing)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = subviews.filter { !$0[UsedSpace.self] }
        let sizes = rows.map { $0.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil)) }
        let placed = Self.place(sizes.map(\.height), spacing: spacing, scale: scale)
        let top = anchor?.top(of: rows.map { $0[RowIdentity.self] }, at: placed.tops, padding: padding) ?? padding
        return CGSize(width: sizes.map(\.width).max() ?? 0, height: top + placed.height + padding)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let offered = ProposedViewSize(width: proposal.width ?? bounds.width, height: nil)
        let rows = subviews.filter { !$0[UsedSpace.self] }
        let sizes = rows.map { $0.sizeThatFits(offered) }
        let placed = Self.place(sizes.map(\.height), spacing: spacing, scale: scale)
        let identities = rows.map { $0[RowIdentity.self] }
        let top = anchor?.place(identities, at: placed.tops, padding: padding) ?? padding
        for (index, row) in rows.enumerated() {
            row.place(
                at: CGPoint(x: bounds.minX, y: bounds.minY + top + placed.tops[index]), anchor: .topLeading,
                proposal: ProposedViewSize(width: offered.width, height: sizes[index].height))
        }
        for marker in subviews where marker[UsedSpace.self] {
            marker.place(
                at: CGPoint(x: bounds.minX, y: bounds.minY + top - padding), anchor: .topLeading,
                proposal: ProposedViewSize(width: 1, height: placed.height + 2 * padding))
        }
    }
}

/// Where a conversation's rows were last put (`WholePixelStack`), so the next layout can leave
/// them there. Behind a lock: SwiftUI doesn't promise a layout the main thread.
final class RowAnchor: Sendable {
    /// How far down its own space a stack puts its first rows: the room earlier ones go into.
    /// More than a conversation's history comes to, and few enough points that a pixel is
    /// still exact.
    static let headroom: CGFloat = 1_000_000

    private struct Placed {
        /// Each row's top at the last layout.
        var tops: [Int: CGFloat] = [:]
        /// The first row's.
        var first: CGFloat?
        /// The room above the first row.
        var padding: CGFloat = 0
        /// The row that stays where it is, chosen when the conversation last moved.
        var held: (row: Int, top: CGFloat)?
        /// How far every row has been moved down to make room above, which the scroll view
        /// hasn't followed yet (`takeShift`).
        var shift: CGFloat = 0
        /// The top of what's in sight, in the stack's space.
        var sight: CGFloat?
        /// The stack has been asked its size since its rows were last placed.
        var isMeasured = false
        /// Where the conversation has moved to since (`see`).
        var seen: CGFloat?
    }

    private let placed = Mutex(Placed())

    /// The scroll view says where the top of what's in sight is, in the stack's space. The row
    /// there is the one the next layout holds.
    ///
    /// The next, not one under way. SwiftUI asks the stack its size and places its rows later,
    /// as it draws, and a conversation following its end moves in between, as soon as it hears
    /// the new height. Rows placed for the row then at the top, where a row between the two had
    /// changed height, landed off the space SwiftUI had measured for them, which it doesn't
    /// measure again: the conversation's end sat under the message box until something else
    /// changed. So a move made since the stack was measured counts once its rows are placed.
    func see(_ sight: CGFloat) {
        placed.withLock {
            if $0.isMeasured { $0.seen = sight } else { Self.look(at: sight, in: &$0) }
        }
    }

    private static func look(at sight: CGFloat, in placed: inout Placed) {
        guard placed.sight != sight else { return }
        placed.sight = sight
        placed.held = nil
    }

    /// Where the first of these rows goes, given how far below it each one is. Rows are told
    /// apart by `rows`, `nil` for one that's never the row held.
    func top(of rows: [Int?], at offsets: [CGFloat], padding: CGFloat) -> CGFloat {
        placed.withLock {
            $0.isMeasured = true
            return Self.resolve(rows, offsets, padding: padding, in: $0).top
        }
    }

    /// The same, remembered: the rows are being placed.
    func place(_ rows: [Int?], at offsets: [CGFloat], padding: CGFloat) -> CGFloat {
        placed.withLock { placed in
            let resolved = Self.resolve(rows, offsets, padding: padding, in: placed)
            placed.held = resolved.held
            placed.shift += resolved.down
            placed.first = resolved.top
            placed.padding = padding
            placed.tops = [:]
            for (index, row) in rows.enumerated() {
                guard let row, index == 0 || rows[index - 1] != row else { continue }
                placed.tops[row] = resolved.top + offsets[index]
            }
            placed.isMeasured = false
            if let seen = placed.seen {
                placed.seen = nil
                Self.look(at: seen, in: &placed)
            }
            return resolved.top
        }
    }

    private static func resolve(_ rows: [Int?], _ offsets: [CGFloat], padding: CGFloat, in placed: Placed) -> (
        top: CGFloat, held: (row: Int, top: CGFloat)?, down: CGFloat
    ) {
        var choice: (index: Int, row: Int, top: CGFloat)?
        if let held = placed.held, let index = rows.firstIndex(of: held.row) {
            choice = (index, held.row, held.top)
        } else {
            // The last row that starts at or above the top of what's in sight; the first there
            // is, when none does.
            for (index, row) in rows.enumerated() {
                guard let row, index == 0 || rows[index - 1] != row, let top = placed.tops[row] else { continue }
                if choice == nil || top <= (placed.sight ?? -.infinity) { choice = (index, row, top) } else { break }
            }
        }
        guard let choice else { return (placed.first ?? headroom, nil, 0) }
        let top = choice.top - offsets[choice.index]
        // Out of room above: everything moves down, once, and the scroll view follows.
        let down = top - padding < 0 ? headroom - top : 0
        return (top + down, (choice.row, choice.top + down), down)
    }

    /// Where `row` was last put, from the top of the space the rows take up, which is the scroll
    /// view's content (`TranscriptScrollView`); `nil` for a row not laid out.
    func top(of row: Int) -> CGFloat? {
        placed.withLock { placed in
            placed.tops[row].map { $0 - (placed.first ?? 0) + placed.padding }
        }
    }

    /// How far the rows have moved down since this was last asked.
    func takeShift() -> CGFloat {
        placed.withLock {
            defer { $0.shift = 0 }
            return $0.shift
        }
    }
}

/// Which message a row shows.
private struct RowIdentity: LayoutValueKey {
    static let defaultValue: Int? = nil
}

/// Marks the view a stack lays over the space its rows take up.
private struct UsedSpace: LayoutValueKey {
    static let defaultValue = false
}

extension View {
    /// Says which message a conversation's row shows, so its stack can tell the rows it had
    /// from new ones. Rows without one are placed by their neighbours.
    func row(of item: Int) -> some View { layoutValue(key: RowIdentity.self, value: item) }

    /// Laid by a `WholePixelStack` over the space its rows take up, padding included.
    func usedSpace() -> some View { layoutValue(key: UsedSpace.self, value: true) }
}
