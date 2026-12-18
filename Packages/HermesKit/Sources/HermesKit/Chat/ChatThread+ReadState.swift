import Foundation

/// A message to go back to, kept by when it was said and its words: a reloaded transcript numbers
/// its items afresh, and gives a message that arrived live the gateway's time instead.
struct ReturnPoint: Codable, Equatable, Sendable {
    var date: Date?
    var text: String

    init?(_ item: TranscriptItem) {
        guard let text = item.messageText else { return nil }
        self.date = item.date
        self.text = text
    }

    /// The item with these words said nearest this time.
    func find(in items: [TranscriptItem]) -> TranscriptItem.ID? {
        let when = date ?? .distantFuture
        return items.filter { $0.messageText == text }
            .min { abs(($0.date ?? when).timeIntervalSince(when)) < abs(($1.date ?? when).timeIntervalSince(when)) }?
            .id
    }
}

extension TranscriptItem {
    /// The words of a message you can go back to.
    fileprivate var messageText: String? {
        switch content {
        case .user(let text), .assistant(let text), .output(let text): text
        case .background(_, let result): result
        default: nil
        }
    }
}

extension ChatThread {
    /// When the newest message that counts as unread arrived: a reply or a background task's answer.
    var newestUnreadable: Date? {
        state.items.last { item in
            switch item.content {
            case .assistant, .background: return true
            default: return false
            }
        }?.date
    }

    /// Marked unread, here or on another device: shown unread, with no count unless replies came.
    public var isMarkedUnread: Bool { markedUnreadAt != nil }

    /// Mark as Unread. Stays until you open the chat again, even while it's on screen, and opening it
    /// goes back to `item` on this device. The app tells the gateway (`ReadSync.markUnread`).
    func markUnread(from item: TranscriptItem?) {
        markedUnreadAt = .now
        returnPoint = item.flatMap(ReturnPoint.init)
    }

    /// Mark as Read: nothing in the chat counts as unread any more, here or, through the gateway, on
    /// your other devices.
    func markRead() {
        markedUnreadAt = nil
        returnPoint = nil
        markViewed()
    }

    /// The chat was opened: a mark goes, and the message it was marked from, if it's still there,
    /// is where to show. Coming back to a window that already shows it isn't opening it. `again`:
    /// a kept Mac chat shown again, or opened in a window of its own beside it, which keeps its NEW
    /// line unless new replies place another.
    public func opened(again: Bool = false) -> TranscriptItem.ID? {
        let target = returnPoint?.find(in: state.items)
        newLines.opened(at: target == nil ? nil : returnPoint, unread: unreadCount, since: lastViewed, again: again)
        returnPoint = nil
        guard isMarkedUnread else { return target }
        markedUnreadAt = nil
        if isVisible { markViewed() }
        return target
    }

    /// Where opening the chat goes now (`NewLineKeeper.opening`), whichever comes first: the view
    /// opening it or the chat counting as looked at. `nil` with Mark as Unread's message to go to.
    public var openingLine: NewLine? {
        guard returnPoint?.find(in: state.items) == nil else { return nil }
        return newLines.opening(unread: unreadCount, since: lastViewed)
    }

    /// The chat's first load since it came on screen, an attach or a catch-up after a drop, is the
    /// one opening it: replies in it newer than the read time the chat had then are new, though
    /// coming on screen marked them read, and the NEW line goes above the first. Shown from a copy
    /// that lacked them (a notification tapped before the app was woken for it, a cold launch, a
    /// stale saved copy), the chat had no line and opened at the end. A reply you watched arrive
    /// or a message you sent drops that read time (`readBeforeLoad`), as does leaving the chat,
    /// and so does this load; Mark as Unread's message keeps its line. `lineLoads` counts the
    /// loads that leave a line placed since the chat came on screen, which iPhone opens at; one
    /// kept from before you went away isn't.
    func placeLineAfterLoad() {
        guard placesLineAfterLoad, let since = readBeforeLoad, isVisible else { return }
        readBeforeLoad = nil
        guard newLine?.isReturnPoint != true else { return }
        let news = state.items.count { $0.isNews && ($0.date ?? .distantPast) > since }
        newLines.cameOnScreen(unread: news, since: since)
        if newLines.placed { lineLoads += 1 }
    }

    /// The chat on screen picked again, in the sidebar or from its tile: for one marked unread,
    /// that's opening it, as in Messages. Otherwise nothing, as a click picks the chat it opens
    /// twice (as it's pressed and as it's let go), and opening it again would clear its NEW line.
    public func openedAgain() {
        guard isMarkedUnread else { return }
        _ = opened()
    }

    /// The gateway's read time is 0: marked unread on another device, or here by a write that got
    /// there. Leaves the count alone, as Hermes gives none.
    func adoptUnread() {
        unreadOnGateway = true
        if markedUnreadAt == nil { markedUnreadAt = .now }
    }

    /// The chat was read up to `date` (the gateway's time) on another device: what came before it
    /// stops counting as unread here, and a mark made before then goes. Never adds to the count.
    func adoptRead(at date: Date) {
        unreadOnGateway = false
        readOnGateway = max(readOnGateway ?? .distantPast, date)
        if let markedUnreadAt, date > markedUnreadAt {
            self.markedUnreadAt = nil
            returnPoint = nil
        }
        // Read there before the load lands: no line above what was read.
        if let since = readBeforeLoad { readBeforeLoad = max(since, date) }
        guard date > lastViewed ?? .distantPast else { return }
        lastViewed = date
        let newer = state.items.filter { item in
            switch item.content {
            case .assistant, .background, .routine: return (item.date ?? .distantPast) > date
            default: return false
            }
        }
        unreadCount = min(unreadCount, newer.count)
    }
}
