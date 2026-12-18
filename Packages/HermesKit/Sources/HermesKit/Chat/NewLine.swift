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

/// The NEW line of one chat or room. It's placed as the chat comes on screen with replies unread,
/// or as it's opened, whichever is first, and stays while you're in it: a Mac window coming back
/// to the front comes on screen again, but only replies that arrived meanwhile move the line.
/// Opening the chat again with none clears it, as iPhone does coming back to it from a page
/// pushed over it. Showing a kept Mac chat again doesn't, nor opening it in a window of its own
/// (`again`): the line going would move what you'd left on screen.
struct NewLineKeeper {
    private(set) var line: NewLine?
    /// Placed since the chat last came on screen.
    private var placed = false
    /// Opened since it last came on screen.
    private var isOpen = false

    mutating func cameOnScreen(unread count: Int, since lastViewed: Date?) {
        guard let unread = NewLine.unread(count: count, since: lastViewed) else { return }
        line = unread
        placed = true
    }

    /// The chat's first load since it came on screen brought `count` replies after `lastViewed`,
    /// its read time then (`ChatThread.placeLineAfterLoad`): the line goes above the first.
    mutating func loaded(unread count: Int, since lastViewed: Date) {
        cameOnScreen(unread: count, since: lastViewed)
    }

    mutating func wentOffScreen() {
        placed = false
        isOpen = false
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
