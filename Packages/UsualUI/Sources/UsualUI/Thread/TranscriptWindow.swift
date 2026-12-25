import Foundation
import HermesKit

/// The part of a long conversation that's built. The transcript's stack isn't lazy (see the
/// known issues), so each message in it is measured on every layout: a chat of a few hundred
/// took most of a second to open and stuttered as the window resized. A conversation shows its
/// newest messages and adds earlier ones as you scroll up to them.
///
/// A jump to a message far up shows the message and a few either side, apart from the newest
/// ones (`go`), and adds later ones as you scroll down to them. Built down to the newest, a
/// jump 800 messages up held the Mac for seconds (December 2026).
struct TranscriptWindow: Equatable {
    /// What a conversation opens with: enough to fill a tall window with short messages, few
    /// enough that switching chats stays quick. A short page fills up from the next ones.
    static let first = 12
    /// What scrolling up adds each time. Few on the Mac, where the rest stay where they are
    /// (`WholePixelStack`) and what's added is all there is to build; iPhone's scroll view
    /// moves for each lot, so it takes more at once.
    #if os(macOS)
        /// Not fewer: each lot is one more commit for a scroll under way to get past, and the
        /// trackpad's scrolling, which AppKit draws from a thread of its own, stands still for
        /// a refresh when the two meet. Not more: a wheel being turned is carried through one
        /// lot for a fifth of a second (`TranscriptWheel.carryOn`).
        static let page = 6
        /// What's added while nothing scrolls, to have more ready: a click or a key that comes
        /// in meanwhile waits for a lot to be built, so these are small.
        static let spare = 2
    #else
        static let page = 30
    #endif
    /// A jump to a message no further than this from what's built builds what's between; a
    /// further one starts a window around the message (`go`).
    static let near = 2 * first
    /// The rows built either side of a message a jump went far to, which it's shown in the middle
    /// of: about half a screen of short messages each way. The rest of the screen fills up a few
    /// at a time after it's shown, as earlier messages do. All in the jump's own pass, a screen's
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

    /// Where the shown items start. `including` keeps an item in view, such as one a search
    /// jumped to, or the NEW line the chat opens at.
    func start(in items: [TranscriptItem], including target: Int? = nil) -> Int {
        let newest = max(items.count - Self.first, 0)
        var start = newest
        if let firstID {
            // Undo can remove the first item shown; the one now in its place takes it.
            start = items.firstIndex { $0.id == firstID } ?? (firstAt < items.count ? firstAt : newest)
        }
        if !leftOpening, let target, let index = items.firstIndex(where: { $0.id == target }) {
            start = min(start, index)
        }
        return start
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

    /// Back to the newest page, held there so messages arriving at the end don't push the top
    /// ones out from under the reader.
    mutating func reset(_ items: [TranscriptItem]) {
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
    /// to; one further away gets a window of its own, `around` rows either side of it, counting
    /// the items `shown` (tool lines Simple view hides make none), and what was shown goes.
    /// What's between is built only as you scroll to it, as earlier messages are. Without
    /// `apart` (iPhone, `jumpsApart`) nothing changes here: `start(including:)` widens what's
    /// shown down to the message.
    mutating func go(
        to target: Int, in items: [TranscriptItem], apart: Bool = jumpsApart,
        shown: (TranscriptItem) -> Bool = { _ in true }
    ) {
        guard let index = items.firstIndex(where: { $0.id == target }) else { return }
        // A jump is a new place to show, even where it doesn't get a window of its own (iPhone):
        // the newest page the way back left mustn't hide the message `start(including:)` widens to.
        leftOpening = false
        guard apart else { return }
        let start = start(in: items)
        let end = end(in: items)
        if index >= start, index < end { return }
        if index < start, start - index <= Self.near {
            setFirst(index, in: items)
            return
        }
        let below = Self.index(after: index, rows: Self.around, in: items, shown: shown)
        if index >= end, index - end < Self.near {
            setLast(below, in: items)
        } else {
            setFirst(Self.index(before: index, rows: Self.around, in: items, shown: shown), in: items)
            setLast(below, in: items)
        }
    }

    /// The item `rows` shown items before `index`, or the first.
    private static func index(
        before index: Int, rows: Int, in items: [TranscriptItem], shown: (TranscriptItem) -> Bool
    ) -> Int {
        var counted = 0
        var at = index
        while at > 0, counted < rows {
            at -= 1
            if shown(items[at]) { counted += 1 }
        }
        return at
    }

    /// The item `rows` shown items after `index`, or the last.
    private static func index(
        after index: Int, rows: Int, in items: [TranscriptItem], shown: (TranscriptItem) -> Bool
    ) -> Int {
        var counted = 0
        var at = index
        while at < items.count - 1, counted < rows {
            at += 1
            if shown(items[at]) { counted += 1 }
        }
        return at
    }

    /// Ends the window at `index`, or at the newest when that's no more than an opening's page
    /// away: those few are built rather than left for a scroll to come to.
    private mutating func setLast(_ index: Int, in items: [TranscriptItem]) {
        lastID = index >= items.count - Self.first ? nil : items[index].id
        lastAt = index
    }

    /// The reader is back at the end: the newest page, as the way back from a far jump builds it.
    mutating func backAtEnd(_ items: [TranscriptItem]) {
        showNewest(items)
    }

    /// Rows kept above the newest page while the reader stays at the end. The newest page is
    /// `first`. Eight Mac pages (`page` is 6) are 48, so 60 rows stay: more than the 42 a
    /// 2,500 pt window built when a chat opened, and more than the three screens the Mac keeps
    /// ready above the end, so a drop isn't filled straight back in. iPhone adds a page of 30
    /// at a time, so one page above the newest leaves a like amount.
    static var aboveEnd: Int {
        #if os(macOS)
            page * 8
        #else
            page
        #endif
    }

    /// Drops rows well above the newest page while the reader stays at the end. Returns how many
    /// items left the start. Scrolled up, or still scrolling, nothing is dropped. The NEW line
    /// the chat opened at is left above, as the way back leaves it: kept in what's shown, it
    /// would build every row between.
    mutating func dropAboveNewestPage(
        in items: [TranscriptItem], followingEnd: Bool, scrolling: Bool
    ) -> Int {
        guard followingEnd, !scrolling, !hasLater(in: items) else { return 0 }
        let start = start(in: items)
        let keepFrom = max(items.count - Self.first - Self.aboveEnd, 0)
        guard start < keepFrom else { return 0 }
        setFirst(keepFrom, in: items)
        leftOpening = true
        return keepFrom - start
    }

    /// Adds `count` earlier items; `false` when there are none left to add.
    mutating func showEarlier(_ count: Int, in items: [TranscriptItem], including target: Int? = nil) -> Bool {
        let start = start(in: items, including: target)
        guard start > 0 else { return false }
        setFirst(max(start - count, 0), in: items)
        return true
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
