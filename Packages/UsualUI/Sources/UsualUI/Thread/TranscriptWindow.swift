import Foundation
import HermesKit

/// The part of a long conversation that's built. The transcript's stack isn't lazy (see the
/// known issues), so each message in it is measured on every layout: a chat of a few hundred
/// took most of a second to open and stuttered as the window resized. A conversation shows its
/// newest messages and adds earlier ones as you scroll up to them.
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
    /// The earliest item shown; `nil` shows the newest page.
    private(set) var firstID: Int?

    /// Where the shown items start. `including` keeps an item in view, such as one a search
    /// jumped to.
    func start(in items: [TranscriptItem], including target: Int? = nil) -> Int {
        let newest = max(items.count - Self.first, 0)
        var start = newest
        if let firstID {
            // Undo can remove the first item shown; the one after it takes its place.
            start = items.firstIndex { $0.id == firstID } ?? items.firstIndex { $0.id > firstID } ?? newest
        }
        if let target, let index = items.firstIndex(where: { $0.id == target }) { start = min(start, index) }
        return start
    }

    /// Back to the newest page, held there so messages arriving at the end don't push the top
    /// ones out from under the reader.
    mutating func reset(_ items: [TranscriptItem]) {
        firstID = items.isEmpty ? nil : items[max(items.count - Self.first, 0)].id
    }

    /// Held at the newest page as the chat opens, unless a page was added already: a short newest
    /// page asks for one in its first layout, which comes before the view's own setup.
    mutating func hold(_ items: [TranscriptItem]) {
        if firstID == nil { reset(items) }
    }

    /// Adds `count` earlier items; `false` when there are none left to add.
    mutating func showEarlier(_ count: Int, in items: [TranscriptItem], including target: Int? = nil) -> Bool {
        let start = start(in: items, including: target)
        guard start > 0 else { return false }
        firstID = items[max(start - count, 0)].id
        return true
    }
}
