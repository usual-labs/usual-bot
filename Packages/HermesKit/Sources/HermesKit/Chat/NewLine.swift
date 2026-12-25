import Foundation

/// Where the NEW line goes in a chat or room on screen, as in Grok: above the first reply that was
/// unread when you opened it, or the message you marked it unread from. Kept by time or words, not
/// item ID, as a reloaded transcript numbers its items afresh.
public struct NewLine: Equatable, Sendable {
    enum Place: Equatable, Sendable {
        /// Replies after this time; `nil` when the chat has no read time, so the last `count` replies.
        case since(Date?, count: Int)
        /// The message Mark as Unread was chosen on.
        case at(ReturnPoint)
    }

    let place: Place

    /// Mark as Unread's message, which opening the chat jumps back to (`ChatThread.opened`). The
    /// other lines are where a chat opens at its first new message.
    public var isReturnPoint: Bool {
        if case .at = place { true } else { false }
    }

    /// The unread replies of a chat or room becoming visible; `nil` with none.
    static func unread(count: Int, since lastViewed: Date?) -> NewLine? {
        count > 0 ? NewLine(place: .since(lastViewed, count: count)) : nil
    }

    /// The item the line goes above, if it's still in `items`.
    public func itemID(in items: [TranscriptItem]) -> TranscriptItem.ID? {
        switch place {
        case .at(let point):
            return point.find(in: items)
        case .since(let date?, _):
            return items.first { $0.isNews && ($0.date ?? .distantPast) > date }?.id
        case .since(nil, let count):
            let news = items.filter(\.isNews)
            return news.count >= count ? news[news.count - count].id : news.first?.id
        }
    }
}

/// The NEW line of one chat or room. It marks what was new when you arrived: placed as the chat
/// comes on screen with replies unread, or as it's opened, whichever is first, and stays while
/// you're in it. The window going to the back and coming to the front, the app hiding, the
/// screen locking, or a sheet or panel over the chat comes on screen again without leaving: the
/// line stays, and only replies that arrived meanwhile move it. Leaving (another chat or room
/// taking this one's place, or this window closing) clears it while the chat is hidden, unless
/// it's Mark as Unread's. Coming back places a line only if replies arrived meanwhile, above the
/// first of them. Opening the chat again with none also clears it, as iPhone does coming back
/// from a page pushed over it. A window of its own (`again`) keeps the line.
struct NewLineKeeper {
    private(set) var line: NewLine?
    /// Placed since the chat last came on screen.
    private(set) var placed = false
    /// Opened since it last came on screen.
    private var isOpen = false

    mutating func cameOnScreen(unread count: Int, since lastViewed: Date?) {
        guard let unread = NewLine.unread(count: count, since: lastViewed) else { return }
        line = unread
        placed = true
    }

    mutating func wentOffScreen() {
        placed = false
        isOpen = false
    }

    /// Another chat or room took this one's place, or its window closed. Mark as Unread's line
    /// stays until the chat is opened again.
    mutating func left() {
        guard line?.isReturnPoint != true else { return }
        line = nil
        placed = false
    }

    /// Where opening the chat now goes: the line placed since it came on screen, else its unread
    /// replies. The same before and after the chat comes on screen, which marks them read.
    /// `nil` for Mark as Unread's message, which the opening jumps to instead.
    func opening(unread count: Int, since lastViewed: Date?) -> NewLine? {
        let line = placed ? line : NewLine.unread(count: count, since: lastViewed)
        return line?.isReturnPoint == true ? nil : line
    }

    /// The chat was opened, before or after it came on screen: an older line goes, and Mark as
    /// Unread's message, if it's still there, takes the line. Opened first (the Mac app not yet
    /// active, say), unread replies place the line here; coming on screen then places the same one.
    mutating func opened(
        at point: ReturnPoint? = nil, unread count: Int, since lastViewed: Date?, again: Bool = false
    ) {
        defer { isOpen = true }
        if let point {
            line = NewLine(place: .at(point))
            placed = true
            return
        }
        guard !placed || isOpen else { return }
        let unread = NewLine.unread(count: count, since: lastViewed)
        guard unread != nil || !again else { return }
        line = unread
        placed = unread != nil
    }
}

extension TranscriptItem {
    /// What counts as unread: a Bot's reply, a background task's answer, a routine's result, or a
    /// room member's message.
    var isNews: Bool {
        switch content {
        case .assistant, .background, .routine, .member: true
        default: false
        }
    }
}
