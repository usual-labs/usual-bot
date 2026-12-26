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
    /// The opening's own load: the row its first layout puts at the top (`RowAnchor.Hold`).
    var hold: RowAnchor.Hold? = nil

    /// Where rows this tall go, and how tall they are together. A row that `grows` has no more
    /// room above it than its own height: one growing in from nothing (a call's line) moves the
    /// rows above it by its height alone, not the whole gap in the first frame.
    nonisolated static func place(
        _ heights: [CGFloat], spacing: CGFloat, scale: CGFloat, grows: [Bool] = []
    ) -> (tops: [CGFloat], height: CGFloat) {
        let scale = max(scale, 1)
        var tops: [CGFloat] = []
        var y: CGFloat = 0
        for (index, height) in heights.enumerated() {
            let height = (height * scale).rounded(.up) / scale
            if index > 0 { y += index < grows.count && grows[index] ? min(spacing, height) : spacing }
            tops.append(y)
            y += height
        }
        return (tops, y)
    }

    /// The width each row is offered: the stack's, or the one a row held at an earlier zoom was
    /// laid out at (`StagedZoom`).
    private func widths(of rows: [Int?], offered: CGFloat?) -> [CGFloat?] {
        let held = anchor?.heldWidths(offered: offered) ?? [:]
        return rows.map { row in row.flatMap { held[$0] } ?? offered }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = subviews.filter { !$0[UsedSpace.self] }
        let identities = rows.map { $0[RowIdentity.self] }
        let widths = widths(of: identities, offered: proposal.width)
        let sizes = rows.indices.map { rows[$0].sizeThatFits(ProposedViewSize(width: widths[$0], height: nil)) }
        let placed = Self.place(
            sizes.map(\.height), spacing: spacing, scale: scale, grows: rows.map { $0[GrowsIn.self] })
        let top =
            anchor?.top(of: identities, at: placed.tops, height: placed.height, padding: padding, hold: hold)
            ?? padding
        // As wide as offered, even when a row is wider: as wide as its widest row, the column
        // was centred wider than the chat, and every row lost its leading edge, a wide table's
        // first column with it. Such a row runs past the trailing edge instead.
        return CGSize(
            width: proposal.width ?? sizes.map(\.width).max() ?? 0, height: top + placed.height + padding)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        // The width `sizeThatFits` measured the rows at, so they're placed as tall as measured.
        let offered = ProposedViewSize(width: proposal.width, height: nil)
        let rows = subviews.filter { !$0[UsedSpace.self] }
        let identities = rows.map { $0[RowIdentity.self] }
        let widths = widths(of: identities, offered: offered.width)
        let sizes = rows.indices.map { rows[$0].sizeThatFits(ProposedViewSize(width: widths[$0], height: nil)) }
        let placed = Self.place(
            sizes.map(\.height), spacing: spacing, scale: scale, grows: rows.map { $0[GrowsIn.self] })
        let top =
            anchor?.place(
                identities, at: placed.tops, height: placed.height, padding: padding, hold: hold,
                heights: sizes.map(\.height), width: offered.width) ?? padding
        for (index, row) in rows.enumerated() {
            row.place(
                at: CGPoint(x: bounds.minX, y: bounds.minY + top + placed.tops[index]), anchor: .topLeading,
                proposal: ProposedViewSize(width: widths[index], height: sizes[index].height))
        }
        #if DEBUG
            anchor?.noteOrigin(bounds.minY)
            anchor?.record(
                rows.indices.map {
                    (
                        identities[$0],
                        CGRect(x: 0, y: top + placed.tops[$0], width: sizes[$0].width, height: sizes[$0].height)
                    )
                })
        #endif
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
        /// How tall what's in sight is.
        var sightHeight: CGFloat = 0
        /// The stack has been asked its size since its rows were last placed.
        var isMeasured = false
        /// Where the conversation has moved to since (`see`).
        var seen: CGFloat?
        /// Where the rows end, padding included.
        var bottom: CGFloat = 0
        /// The opening's row, kept near the top of what's in sight (`pin`).
        var pin: Int?
        /// The pin couldn't be kept, until the conversation takes it (`takeLost`).
        var lost = false
        /// The last load an opening's row was held in (`Hold`), and what its layout did, until
        /// the conversation takes it.
        var heldLoad: Int?
        var landing: Landing?
        /// Where each row ends, and the width the rows were last offered (`ZoomStage`).
        var ends: [Int: CGFloat] = [:]
        var width: CGFloat?
        /// The widths rows held at an earlier zoom were laid out at (`StagedZoom`), while the
        /// stack is offered `heldAgainst`, the new zoom's column; another (a resize, a side panel)
        /// lets the holds go (`columnChanged`). Until the zoom's frame is committed, the last width
        /// offered is the column: the pane takes the zoom a pass after the rows (`settleColumn`).
        var heldWidths: [Int: CGFloat] = [:]
        var heldAgainst: CGFloat?
        var columnSettled = true
        #if DEBUG
            /// Each row's frame as last placed, for tests.
            var frames: [(row: Int?, frame: CGRect)] = []
            var highestOrigin: CGFloat?
            var events: [Event] = []
        #endif
    }

    private let placed = Mutex(Placed())
    /// Told when a layout made a `Landing`.
    private let told = Mutex<(@Sendable () -> Void)?>(nil)
    /// Told when the stack was offered another width while rows were held at theirs.
    private let columnChanged = Mutex<(@Sendable () -> Void)?>(nil)

    /// The opening's own load (`ConversationOpening`): the row its first layout puts `margin`
    /// below the top of what's in sight, without moving the scroll view.
    struct Hold: Equatable, Sendable {
        var load: Int
        /// `nil` with nothing to open at by then: the load goes to the end, as any does.
        var row: Int?
        var margin: CGFloat
    }

    /// What the first layout of a `Hold`'s load did.
    struct Landing: Equatable, Sendable {
        var load: Int
        /// The row, there. `nil` when it isn't among the rows, or the rows end too soon below it
        /// for it to be at the top.
        var row: Int?
    }

    /// The scroll view says where the top of what's in sight is, in the stack's space. The row
    /// there is the one the next layout holds.
    ///
    /// The next, not one under way. SwiftUI asks the stack its size and places its rows later,
    /// as it draws, and a conversation following its end moves in between, as soon as it hears
    /// the new height. Rows placed for the row then at the top, where a row between the two had
    /// changed height, landed off the space SwiftUI had measured for them, which it doesn't
    /// measure again: the conversation's end sat under the message box until something else
    /// changed. So a move made since the stack was measured counts once its rows are placed.
    func see(_ sight: CGFloat, height: CGFloat = 0) {
        placed.withLock {
            $0.sightHeight = height
            if $0.isMeasured { $0.seen = sight } else { Self.look(at: sight, in: &$0) }
        }
    }

    private static func look(at sight: CGFloat, in placed: inout Placed) {
        guard placed.sight != sight else { return }
        placed.sight = sight
        // The opening's row stays the one held.
        if placed.pin == nil { placed.held = nil }
    }

    /// An opening put `row` near the top of what's in sight. It stays there until you move the
    /// conversation (`unpin`): it's the row held, so rows above it growing don't move it, and the
    /// scroll view follows it when a layout did (`pinned`).
    func pin(_ row: Int) {
        placed.withLock {
            guard let top = $0.tops[row] else { return }
            $0.held = (row, top)
            $0.pin = row
            // A move seen before this one is over.
            $0.seen = nil
        }
    }

    func unpin() { placed.withLock { $0.pin = nil } }

    /// The pin was lost since this was last asked.
    func takeLost() -> Bool {
        placed.withLock {
            defer { $0.lost = false }
            return $0.lost
        }
    }

    /// What the scroll view does for the pinned row, with the top of what's in sight at `sight`
    /// and `height` of it, `margin` wanted above the row, and its content ending at `end`.
    enum Pinned: Equatable {
        /// Moves the top of what's in sight there.
        case move(CGFloat)
        /// Can't keep it: the rows end too soon below it. The pin is gone.
        case lost
    }

    /// `nil` with no pin, or with the row where it was put.
    func pinned(sight: CGFloat, height: CGFloat, margin: CGFloat, end: CGFloat) -> Pinned? {
        placed.withLock {
            guard let pin = $0.pin, let top = $0.tops[pin] else { return nil }
            let wanted = top - margin
            // The scroll view's end, with the space kept under the rows (`GrowsOnly`), or the rows'
            // own, which it may not have heard of yet.
            guard wanted + height <= max($0.bottom, end) + 0.5 else {
                $0.pin = nil
                $0.lost = true
                return .lost
            }
            return abs(wanted - sight) > 1 ? .move(wanted) : nil
        }
    }

    /// What the first layout of the opening's own load did, once.
    func takeLanding() -> Landing? {
        placed.withLock {
            defer { $0.landing = nil }
            return $0.landing
        }
    }

    /// `tell` hears of each `Landing` as it's made, maybe off the main thread.
    func onLanding(_ tell: @escaping @Sendable () -> Void) { told.withLock { $0 = tell } }

    /// Where the first of these rows goes, given how far below it each one is. Rows are told
    /// apart by `rows`, `nil` for one that's never the row held.
    /// `height`: theirs together. `hold`: the opening's own load (`Hold`).
    func top(of rows: [Int?], at offsets: [CGFloat], height: CGFloat = 0, padding: CGFloat, hold: Hold? = nil)
        -> CGFloat
    {
        placed.withLock {
            $0.isMeasured = true
            return Self.resolve(rows, offsets, height: height, padding: padding, hold: hold, in: $0).top
        }
    }

    /// The same, remembered: the rows are being placed, each `heights` tall, `width` wide.
    func place(
        _ rows: [Int?], at offsets: [CGFloat], height: CGFloat = 0, padding: CGFloat, hold: Hold? = nil,
        heights: [CGFloat] = [], width: CGFloat? = nil
    ) -> CGFloat {
        let (top, landed, column) = placed.withLock { placed in
            let resolved = Self.resolve(rows, offsets, height: height, padding: padding, hold: hold, in: placed)
            if let hold, let landed = resolved.landed {
                placed.heldLoad = hold.load
                placed.landing = Landing(load: hold.load, row: landed ? hold.row : nil)
                // The conversation pins the row again, or sends the load to the end.
                placed.pin = nil
            }
            placed.held = resolved.held
            placed.shift += resolved.down
            placed.first = resolved.top
            placed.padding = padding
            placed.bottom = resolved.top + height + padding
            placed.tops = [:]
            placed.ends = [:]
            placed.width = width
            var column = false
            if !placed.heldWidths.isEmpty, let width {
                if placed.heldAgainst == nil || !placed.columnSettled {
                    placed.heldAgainst = width
                } else if placed.heldAgainst != width {
                    placed.heldWidths = [:]
                    placed.heldAgainst = nil
                    column = true
                }
            }
            for (index, row) in rows.enumerated() {
                guard let row else { continue }
                if index < heights.count {
                    placed.ends[row] = max(placed.ends[row] ?? 0, resolved.top + offsets[index] + heights[index])
                }
                guard index == 0 || rows[index - 1] != row else { continue }
                placed.tops[row] = resolved.top + offsets[index]
            }
            placed.isMeasured = false
            if let seen = placed.seen {
                placed.seen = nil
                Self.look(at: seen, in: &placed)
            }
            return (resolved.top, resolved.landed != nil, column)
        }
        if landed, let tell = told.withLock({ $0 }) { tell() }
        if column, let tell = columnChanged.withLock({ $0 }) { tell() }
        return top
    }

    private static func resolve(
        _ rows: [Int?], _ offsets: [CGFloat], height: CGFloat, padding: CGFloat, hold: Hold?, in placed: Placed
    ) -> (top: CGFloat, held: (row: Int, top: CGFloat)?, down: CGFloat, landed: Bool?) {
        var choice: (index: Int, row: Int, top: CGFloat)?
        var landed: Bool?
        if let hold, hold.load != placed.heldLoad {
            // The opening's own load: its row at the top, while the rows reach past the bottom
            // of what's in sight below it, as the first moment asks (`ConversationScrollState.open`).
            landed = false
            if let row = hold.row, let sight = placed.sight, let index = rows.firstIndex(of: row) {
                let top = sight + hold.margin
                if top - offsets[index] + height + padding > sight + placed.sightHeight + 0.5 {
                    choice = (index, row, top)
                    landed = true
                }
            }
        }
        if choice == nil, let held = placed.held, let index = rows.firstIndex(of: held.row) {
            choice = (index, held.row, held.top)
        } else if choice == nil {
            // The last row that starts at or above the top of what's in sight; the first there
            // is, when none does.
            for (index, row) in rows.enumerated() {
                guard let row, index == 0 || rows[index - 1] != row, let top = placed.tops[row] else { continue }
                if choice == nil || top <= (placed.sight ?? -.infinity) { choice = (index, row, top) } else { break }
            }
        }
        guard let choice else { return (placed.first ?? headroom, nil, 0, landed) }
        let top = choice.top - offsets[choice.index]
        // Out of room above: everything moves down, once, and the scroll view follows.
        let down = top - padding < 0 ? headroom - top : 0
        return (top + down, (choice.row, choice.top + down), down, landed)
    }

    /// Where `row` was last put, from the top of the space the rows take up, which is the scroll
    /// view's content (`TranscriptScrollView`); `nil` for a row not laid out.
    func top(of row: Int) -> CGFloat? {
        placed.withLock { placed in
            placed.tops[row].map { $0 - (placed.first ?? 0) + placed.padding }
        }
    }

    /// Where `row` last ended, in the same coordinates as `top(of:)`; `nil` for a row not laid out.
    func bottom(of row: Int) -> CGFloat? {
        placed.withLock { placed in
            placed.ends[row].map { $0 - (placed.first ?? 0) + placed.padding }
        }
    }

    /// The rows last placed, from the top of the content down.
    func placedRows() -> [(id: Int, bottom: CGFloat)] {
        placed.withLock { placed in
            let origin = (placed.first ?? 0) - placed.padding
            return placed.tops.keys.compactMap { row -> (Int, CGFloat)? in
                guard let end = placed.ends[row] else { return nil }
                return (row, end - origin)
            }
            .sorted { $0.1 < $1.1 }
        }
    }

    /// The rows last placed and the width they were offered, for a zoom to hold them at.
    func laidOut() -> (rows: [Int], width: CGFloat?) {
        placed.withLock { (Array($0.tops.keys), $0.width) }
    }

    /// Rows held at an earlier zoom, each offered `widths` (`StagedZoom`).
    func hold(_ widths: [Int: CGFloat]) {
        guard !widths.isEmpty else { return }
        placed.withLock {
            $0.heldWidths.merge(widths) { old, _ in old }
            $0.heldAgainst = nil
            $0.columnSettled = false
        }
    }

    /// The zoom's frame is committed: another width from now on is another column.
    func settleColumn() { placed.withLock { $0.columnSettled = true } }

    /// These rows take the width the stack is offered again.
    func letGo(_ rows: [Int]) {
        guard !rows.isEmpty else { return }
        placed.withLock { placed in
            for row in rows { placed.heldWidths[row] = nil }
            if placed.heldWidths.isEmpty { placed.heldAgainst = nil }
        }
    }

    /// The widths held rows are offered while the stack is offered `offered`: none once it's
    /// offered another width than it had when they were held.
    func heldWidths(offered: CGFloat?) -> [Int: CGFloat] {
        placed.withLock { placed in
            guard !placed.heldWidths.isEmpty else { return [:] }
            if placed.columnSettled, let against = placed.heldAgainst, against != offered { return [:] }
            return placed.heldWidths
        }
    }

    /// `tell` hears when the stack is offered another width while rows are held at theirs,
    /// maybe off the main thread, in a layout.
    func onColumnChange(_ tell: @escaping @Sendable () -> Void) { columnChanged.withLock { $0 = tell } }

    /// What's in sight: the scroll view's word, or where it was last seen. A conversation never
    /// scrolled counts as at its end.
    private static func sight(of placed: Placed, _ sight: (top: CGFloat, height: CGFloat)?) -> (
        top: CGFloat, height: CGFloat
    ) {
        sight ?? (placed.sight ?? placed.bottom - placed.sightHeight, placed.sightHeight)
    }

    /// How far each row is from what's in sight, in screens: 0 for one in sight.
    private static func screens(to row: Int, in placed: Placed, sight: (top: CGFloat, height: CGFloat)) -> CGFloat? {
        guard let start = placed.tops[row], sight.height > 0 else { return nil }
        let end = max(placed.ends[row] ?? start, start)
        let bottom = sight.top + sight.height
        let distance = end < sight.top ? sight.top - end : start > bottom ? start - bottom : 0
        return distance / sight.height
    }

    /// Whether `row` is within `screens` of what's in sight; `nil` for a row the last layout
    /// didn't place, which is new to the stack.
    func isNear(_ row: Int, screens: CGFloat) -> Bool? {
        placed.withLock { placed in
            guard placed.tops[row] != nil else { return nil }
            return Self.screens(to: row, in: placed, sight: Self.sight(of: placed, nil)).map { $0 <= screens } ?? false
        }
    }

    /// How far these rows are from what's in sight, in screens, or from `sight`; `nil` for rows
    /// the last layout didn't place: gone from the stack.
    func distances(of rows: some Sequence<Int>, sight: (top: CGFloat, height: CGFloat)?) -> [(
        row: Int, screens: CGFloat?
    )] {
        placed.withLock { placed in
            let sight = Self.sight(of: placed, sight)
            return rows.map { row in
                (row, placed.tops[row] == nil ? nil : Self.screens(to: row, in: placed, sight: sight) ?? .infinity)
            }
        }
    }

    #if DEBUG
        /// Tests: each row's frame as last placed, in the stack, with the row it shows.
        func record(_ frames: [(row: Int?, frame: CGRect)]) {
            placed.withLock {
                $0.frames = frames
                $0.events.append(.placed(rows: $0.tops.count))
                if $0.events.count > 400 { $0.events.removeFirst(200) }
            }
        }
        var frames: [(row: Int?, frame: CGRect)] { placed.withLock { $0.frames } }

        /// Tests: the highest the stack itself was put, in the hosting view, since this was last taken.
        func noteOrigin(_ y: CGFloat) { placed.withLock { $0.highestOrigin = min($0.highestOrigin ?? y, y) } }
        func takeHighestOrigin() -> CGFloat? {
            placed.withLock {
                defer { $0.highestOrigin = nil }
                return $0.highestOrigin
            }
        }

        /// Tests: the layouts, and the rows let go from outside an update between them.
        enum Event: Equatable {
            case placed(rows: Int)
            case released(Int)
        }

        func noteReleased(_ count: Int) { placed.withLock { $0.events.append(.released(count)) } }
        var events: [Event] { placed.withLock { $0.events } }
    #endif

    /// How many rows were placed at the last layout.
    var rows: Int { placed.withLock { $0.tops.count } }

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

/// Marks a row that grows in from nothing (`WholePixelStack.place`).
private struct GrowsIn: LayoutValueKey {
    static let defaultValue = false
}

/// Marks the view a stack lays over the space its rows take up.
private struct UsedSpace: LayoutValueKey {
    static let defaultValue = false
}

extension View {
    /// Says which message a conversation's row shows, so its stack can tell the rows it had
    /// from new ones. Rows without one are placed by their neighbours.
    /// On the Mac a row out of sight takes a new zoom a moment later (`StagedZoom`).
    func row(of item: Int) -> some View {
        modifier(StagedZoom(row: item)).layoutValue(key: RowIdentity.self, value: item)
            #if os(iOS)
                .modifier(EarlierHoldReport(row: item))
            #endif
    }

    /// The row grows in from nothing, and its gap with it (`WholePixelStack.place`).
    func growsIn(_ grows: Bool) -> some View { layoutValue(key: GrowsIn.self, value: grows) }

    /// Laid by a `WholePixelStack` over the space its rows take up, padding included.
    func usedSpace() -> some View { layoutValue(key: UsedSpace.self, value: true) }
}
