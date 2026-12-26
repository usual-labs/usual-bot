import Foundation
import HermesKit

/// The part of a long conversation that's built. The transcript's stack isn't lazy (see the
/// known issues), so each message in it is measured on every layout: a chat of a few hundred
/// took most of a second to open and stuttered as the window resized. A conversation opens on
/// its newest 36 rows so the first screen stays quick, then fills up to 150 shown rows at rest.
/// Older rows come only from Load earlier messages, 150 at a time. Scrolling never adds them.
///
/// A jump to a message far up shows the message and a few either side, apart from the newest
/// ones (`go`), and adds later ones as you scroll down to them. Built down to the newest, a
/// jump 800 messages up held the Mac for seconds (December 2026).
struct TranscriptWindow: Equatable {
    /// What a conversation opens with: about three screens of short rows, so a fling that
    /// starts as the chat opens has more built before the edge. The rest of the 150 fill in
    /// at rest.
    static let first = 36
    /// Shown rows a chat holds once the fill is done, and how many a press of Load earlier
    /// messages adds. Counted as the transcript draws them: a folded Bot-to-Bot exchange is one.
    static let held = 150
    /// Shown rows kept above a jump's target, so the landing isn't at the top of what's built.
    static let jumpPad = 20
    /// What scrolling down from a far jump adds. Few on the Mac, where the rest stay where they
    /// are (`WholePixelStack`) and what's added is all there is to build; iPhone's scroll view
    /// takes more at once.
    #if os(macOS)
        /// Not fewer: each lot is one more commit for a scroll under way to get past, and the
        /// trackpad's scrolling, which AppKit draws from a thread of its own, stands still for
        /// a refresh when the two meet. Not more: a wheel being turned is carried through one
        /// lot for a fifth of a second (`TranscriptWheel.carryOn`).
        static let page = 6
        /// What's added while nothing scrolls, to have more ready: a click or a key that comes
        /// in meanwhile waits for a lot to be built, so these are small.
        static let spare = 2
        /// A fill lot at rest at the bottom. Hosted Mac, December 2026: one pass that built
        /// the rest of the window took 155 ms on Scout and 387 ms on Scribe; lots of 4 took
        /// 51 ms and 40 ms. The stack measures every built row.
        static let fillLot = 4
    #else
        static let page = 30
        /// A fill lot at rest at the bottom: small enough that one pass stays short.
        static let fillLot = 4
    #endif
    /// A jump to a message no further than this from what's built builds what's between; a
    /// further one starts a window around the message (`go`).
    static let near = 2 * first
    /// The rows built either side of a message a jump went far to, which it's shown in the middle
    /// of: about half a screen of short messages each way. The rest of the screen fills up a few
    /// at a time after it's shown, as later messages do. All in the jump's own pass, a screen's
    /// worth held the Mac for a tenth of a second or more.
    static let around = 6
    /// Whether a far jump gets a window of its own (`go`). Mac only for now: on iPhone the
    /// landing code was written for a window that runs down to the newest, and with one of its
    /// own a pinned message landed with its start under the banner, or not on screen at all
    /// (December 2026). There a jump widens what's shown down to the message, as it always has.
    #if os(macOS)
        static let jumpsApart = true
    #else
        static let jumpsApart = false
    #endif

    /// The earliest item shown; `nil` shows the newest page.
    private(set) var firstID: Int?
    /// The latest item shown, when that isn't the newest: a jump went far up. `nil` runs to the
    /// end.
    private(set) var lastID: Int?
    /// Where those two were when they were chosen, for when they're gone. Item IDs don't rise
    /// down the chat: a message placed earlier, as one sent from another device or the outbox
    /// is, takes the next ID. So an ID says nothing about where a missing item was.
    private var firstAt = 0
    private var lastAt = 0
    /// Gone back to the newest page by the way back (`showNewest`): it doesn't reach up to the
    /// NEW line the chat opened at, which may be anywhere above.
    private var leftOpening = false
    /// How many shown rows this window means to hold, once filled: 150 at open, 150 more per
    /// press of Load earlier messages. A drop (`keep`) can build fewer; the fill at rest
    /// brings them back while the chat is shown.
    private(set) var loaded = held

    /// Where the shown items start. `including` keeps an item in view, such as one a search
    /// jumped to, or the NEW line the chat opens at, with `jumpPad` shown rows above it.
    func start(
        in items: [TranscriptItem], including target: Int? = nil,
        shown: (Int) -> Bool = { _ in true }, exchanges: [BotExchange] = []
    ) -> Int {
        let newest = max(items.count - Self.first, 0)
        var start = newest
        if let firstID {
            // Undo can remove the first item shown; the one now in its place takes it.
            start = items.firstIndex { $0.id == firstID } ?? (firstAt < items.count ? firstAt : newest)
        }
        if !leftOpening, let target, let index = items.firstIndex(where: { $0.id == target }) {
            let padded = Self.index(before: index, rows: Self.jumpPad, in: items, shown: shown)
            start = min(start, Self.unsplit(padded, exchanges: exchanges))
        }
        return Self.unsplit(start, exchanges: exchanges)
    }

    /// Where the shown items end: past the last one, `items.count` when the newest is shown.
    func end(in items: [TranscriptItem]) -> Int {
        guard let lastID else { return items.count }
        // Undo can remove the last item shown; the one before it ends what's shown.
        let last = items.lastIndex { $0.id == lastID } ?? lastAt - 1
        return min(last + 1, items.count)
    }

    /// The newest items aren't shown: a jump went far up and nothing has scrolled down to them.
    func hasLater(in items: [TranscriptItem]) -> Bool { end(in: items) < items.count }

    /// Older shown rows sit above what's built.
    func hasEarlier(
        in items: [TranscriptItem], including target: Int? = nil,
        shown: (Int) -> Bool = { _ in true }, exchanges: [BotExchange] = []
    ) -> Bool {
        start(in: items, including: target, shown: shown, exchanges: exchanges) > 0
    }

    /// Shown rows currently built, from the start down to the end.
    func shownCount(
        in items: [TranscriptItem], including target: Int? = nil,
        shown: (Int) -> Bool = { _ in true }, exchanges: [BotExchange] = []
    ) -> Int {
        let from = start(in: items, including: target, shown: shown, exchanges: exchanges)
        let to = end(in: items)
        return (from..<to).count(where: shown)
    }

    /// Whether the finished window still leaves older rows above it. A chat whose true start
    /// is inside the window never does, so it never shows Loading.
    func windowLeavesEarlier(
        in items: [TranscriptItem], shown: (Int) -> Bool = { _ in true }
    ) -> Bool {
        items.indices.count(where: shown) > loaded
    }

    /// Loading only while older rows of this window are still unbuilt and the reader is within
    /// a screen of the built edge. A short chat never shows it: its start is inside the window.
    func showsLoading(
        in items: [TranscriptItem], nearEdge: Bool, including target: Int? = nil,
        shown: (Int) -> Bool = { _ in true }, exchanges: [BotExchange] = []
    ) -> Bool {
        nearEdge && windowLeavesEarlier(in: items, shown: shown)
            && needsFill(in: items, including: target, shown: shown, exchanges: exchanges)
    }

    /// How many shown rows the next fill lot builds. Resting at the built edge, the rest of
    /// the window comes in one lot, so the rows on screen are not pushed once per small lot.
    /// At rest at the bottom, each lot is `fillLot`, so no pass lays out the whole window.
    func fillLotNow(
        atEdge: Bool, in items: [TranscriptItem], including target: Int? = nil,
        shown: (Int) -> Bool = { _ in true }, exchanges: [BotExchange] = []
    ) -> Int {
        let left = loaded - shownCount(in: items, including: target, shown: shown, exchanges: exchanges)
        return atEdge ? max(left, 1) : Self.fillLot
    }

    /// The fill hasn't reached `loaded` yet, and there are older rows to build.
    func needsFill(
        in items: [TranscriptItem], including target: Int? = nil,
        shown: (Int) -> Bool = { _ in true }, exchanges: [BotExchange] = []
    ) -> Bool {
        hasEarlier(in: items, including: target, shown: shown, exchanges: exchanges)
            && shownCount(in: items, including: target, shown: shown, exchanges: exchanges) < loaded
            && !hasLater(in: items)
    }

    /// Back to the newest page, held there so messages arriving at the end don't push the top
    /// ones out from under the reader.
    mutating func reset(_ items: [TranscriptItem]) {
        loaded = Self.held
        setFirst(max(items.count - Self.first, 0), in: items)
        lastID = nil
        leftOpening = false
    }

    /// The way back from a window short of the newest: their page, and nothing up to the line the
    /// chat opened at, which would build every row between.
    mutating func showNewest(_ items: [TranscriptItem]) {
        reset(items)
        leftOpening = true
    }

    private mutating func setFirst(_ index: Int, in items: [TranscriptItem]) {
        firstID = items.indices.contains(index) ? items[index].id : nil
        firstAt = index
    }

    /// Held at the newest page as the chat opens, unless a page was added already: a short newest
    /// page asks for one in its first layout, which comes before the view's own setup.
    mutating func hold(_ items: [TranscriptItem]) {
        if firstID == nil { reset(items) }
    }

    /// Shows `target`, a message a jump goes to. One near what's shown joins it, as if scrolled
    /// to; one further away gets a window of its own, `jumpPad` rows above it and `around` below,
    /// counting the items `shown` (tool lines Simple view hides make none), and what was shown
    /// goes. What's between is built only as you scroll down to it. Without `apart` (iPhone,
    /// `jumpsApart`) nothing changes here: `start(including:)` widens what's shown down to the
    /// message, with `jumpPad` rows above it.
    mutating func go(
        to target: Int, in items: [TranscriptItem], apart: Bool = jumpsApart,
        shown: (TranscriptItem) -> Bool = { _ in true }
    ) {
        go(to: target, in: items, apart: apart, shownAt: { shown(items[$0]) })
    }

    mutating func go(
        to target: Int, in items: [TranscriptItem], apart: Bool = jumpsApart,
        shownAt shown: (Int) -> Bool, exchanges: [BotExchange] = []
    ) {
        guard apart else {
            guard let index = items.firstIndex(where: { $0.id == target }) else { return }
            let padded = Self.unsplit(
                Self.index(before: index, rows: Self.jumpPad, in: items, shown: shown), exchanges: exchanges)
            let current = start(in: items, shown: shown, exchanges: exchanges)
            if padded < current { setFirst(padded, in: items) }
            loaded = max(loaded, shownCount(in: items, shown: shown, exchanges: exchanges))
            return
        }
        guard let index = items.firstIndex(where: { $0.id == target }) else { return }
        let start = start(in: items, shown: shown, exchanges: exchanges)
        let end = end(in: items)
        leftOpening = false
        if index >= start, index < end { return }
        if index < start, start - index <= Self.near {
            setFirst(
                Self.unsplit(
                    Self.index(before: index, rows: Self.jumpPad, in: items, shown: shown), exchanges: exchanges),
                in: items)
            return
        }
        let below = Self.index(after: index, rows: Self.around, in: items, shown: shown)
        if index >= end, index - end < Self.near {
            setLast(below, in: items)
        } else {
            setFirst(
                Self.unsplit(
                    Self.index(before: index, rows: Self.jumpPad, in: items, shown: shown), exchanges: exchanges),
                in: items)
            setLast(below, in: items)
        }
    }

    /// The item `rows` shown items before `index`, or the first.
    static func index(
        before index: Int, rows: Int, in items: [TranscriptItem], shown: (Int) -> Bool
    ) -> Int {
        var counted = 0
        var at = index
        while at > 0, counted < rows {
            at -= 1
            if shown(at) { counted += 1 }
        }
        return at
    }

    /// The item `rows` shown items after `index`, or the last.
    private static func index(
        after index: Int, rows: Int, in items: [TranscriptItem], shown: (Int) -> Bool
    ) -> Int {
        var counted = 0
        var at = index
        while at < items.count - 1, counted < rows {
            at += 1
            if shown(at) { counted += 1 }
        }
        return at
    }

    /// A folded exchange is one row: never start in its middle.
    static func unsplit(_ index: Int, exchanges: [BotExchange]) -> Int {
        guard let exchange = exchanges.first(where: { $0.items.contains(index) }) else { return index }
        return exchange.items.lowerBound
    }

    /// Ends the window at `index`, or at the newest when that's no more than an opening's page
    /// away: those few are built rather than left for a scroll to come to.
    private mutating func setLast(_ index: Int, in items: [TranscriptItem]) {
        lastID = index >= items.count - Self.first ? nil : items[index].id
        lastAt = index
    }

    /// Keeps the rows from `id` down, and stops reaching up to the NEW line the chat opened at:
    /// that line stays built only while it is still inside what's kept. `including` is the same
    /// item the body holds, so a drop past a line the body still reaches gives those rows back.
    /// `false` when `id` isn't above what's shown, or the newest aren't shown.
    @discardableResult mutating func keep(
        from id: Int, in items: [TranscriptItem], including: Int? = nil
    ) -> Bool {
        guard !hasLater(in: items), let index = items.firstIndex(where: { $0.id == id }) else { return false }
        let start = start(in: items, including: including)
        guard index > start else { return false }
        setFirst(index, in: items)
        leftOpening = true
        return true
    }

    /// Shown again with a NEW line: what's built reaches up to that line, even if rows were
    /// dropped while the chat was away. Rows above the line stay dropped.
    mutating func reachOpening(_ id: Int, in items: [TranscriptItem]) {
        guard let index = items.firstIndex(where: { $0.id == id }) else { return }
        leftOpening = false
        let first = start(in: items)
        if first > index { setFirst(index, in: items) }
    }

    /// A reload that will follow the end: the newest page, and not up to a NEW line far above.
    /// The opening still holds that line while it places the chat (`start(including:)`).
    mutating func followEnd(_ items: [TranscriptItem]) {
        reset(items)
        leftOpening = true
    }

    /// Adds `count` earlier shown rows; `false` when there are none left to add.
    mutating func showEarlier(
        _ count: Int, in items: [TranscriptItem], including target: Int? = nil,
        shown: (Int) -> Bool = { _ in true }, exchanges: [BotExchange] = []
    ) -> Bool {
        let start = start(in: items, including: target, shown: shown, exchanges: exchanges)
        guard start > 0 else { return false }
        let next = Self.unsplit(
            Self.index(before: start, rows: count, in: items, shown: shown), exchanges: exchanges)
        setFirst(next, in: items)
        return true
    }

    /// Fills toward `loaded` shown rows, `count` at a time. `false` when the fill is done.
    mutating func fill(
        _ count: Int = fillLot, in items: [TranscriptItem], including target: Int? = nil,
        shown: (Int) -> Bool = { _ in true }, exchanges: [BotExchange] = []
    ) -> Bool {
        guard needsFill(in: items, including: target, shown: shown, exchanges: exchanges) else { return false }
        let have = shownCount(in: items, including: target, shown: shown, exchanges: exchanges)
        return showEarlier(
            min(count, loaded - have), in: items, including: target, shown: shown, exchanges: exchanges)
    }

    /// The next 150 shown rows, from the button. Grows `loaded` so a later fill doesn't stop short.
    mutating func loadEarlier(
        in items: [TranscriptItem], including target: Int? = nil,
        shown: (Int) -> Bool = { _ in true }, exchanges: [BotExchange] = []
    ) -> Bool {
        guard hasEarlier(in: items, including: target, shown: shown, exchanges: exchanges) else { return false }
        loaded += Self.held
        return showEarlier(Self.held, in: items, including: target, shown: shown, exchanges: exchanges)
    }

    /// Adds `count` later items; `false` when the newest are shown already.
    mutating func showLater(_ count: Int, in items: [TranscriptItem]) -> Bool {
        let end = end(in: items)
        guard end < items.count else {
            lastID = nil
            return false
        }
        setLast(end - 1 + count, in: items)
        return true
    }
}

extension TranscriptWindow {
    /// Shown-row test for a chat: Simple view hides tools, and a folded exchange counts once.
    static func shown(
        in items: [TranscriptItem], showingTools: Bool, keeping kept: Set<Int>, exchanges: [BotExchange]
    ) -> (Int) -> Bool {
        { index in
            guard items.indices.contains(index) else { return false }
            if let exchange = exchanges.first(where: { $0.items.contains(index) }) {
                return exchange.items.lowerBound == index
            }
            return !items[index].isHidden(showingTools: showingTools, keeping: kept)
        }
    }

    /// A room has no folded exchanges.
    static func shownInRoom(in items: [TranscriptItem], showingTools: Bool) -> (Int) -> Bool {
        { index in
            guard items.indices.contains(index) else { return false }
            return showingTools || !items[index].isToolActivity
        }
    }
}
