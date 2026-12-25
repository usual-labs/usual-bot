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

/// The kinds of load that can settle a chat's opening (`placeLineAfterLoad`), as diagnostics name them.
enum OpeningLoad: String {
    case attach
    case catchUp = "catch_up"
    /// The full load after a catch-up that couldn't stand.
    case reload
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
    /// a kept Mac chat shown again, or opened in a window of its own beside it. Leaving already
    /// cleared the unread line; a window of its own (`again`) still keeps the line it had.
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

    /// The load that settles the opening: the first since the chat came on screen unattached that
    /// isn't undone, an attach, a catch-up that ends, or the full load after one that couldn't
    /// (`reload`). Replies in it newer than the read time the chat had then are new, though coming
    /// on screen marked them read, and the NEW line goes above the first. Shown from a copy that
    /// lacked them (a notification tapped before the app was woken for it, a cold launch, a stale
    /// saved copy, a copy saved while a reply ran), the chat had no line and opened at the end.
    /// Only you end the opening sooner: a reply you watched arrive, a message you sent, leaving the
    /// chat (each drops `readBeforeLoad`), or a touch or Jump to Latest, which the conversation
    /// keeps (`ConversationOpening.moved`). Mark as Unread's message keeps its line. `lineLoads`
    /// counts the loads that leave a line placed since the chat came on screen, which iPhone opens
    /// at; one kept from before you went away isn't.
    func placeLineAfterLoad(_ load: OpeningLoad) {
        guard placesLineAfterLoad, let since = readBeforeLoad, isVisible else { return }
        readBeforeLoad = nil
        let tag = "chat=\(Trace.tag(contactID)) load=\(load.rawValue)"
        guard newLine?.isReturnPoint != true else {
            return Trace.event("chat.line", "\(tag) placed=0 skip=return_point")
        }
        let news = state.items.count { $0.isNews && ($0.date ?? .distantPast) > since }
        newLines.cameOnScreen(unread: news, since: since)
        if newLines.placed { lineLoads += 1 }
        Trace.event(
            "chat.line",
            Trace.fields(
                tag, "news=\(news)", "placed=\(newLines.placed ? 1 : 0)",
                since == .distantFuture ? "skip=no_read_time" : "",
                "line_loads=\(lineLoads)"))
    }

    /// A catch-up whose replayed rows would open the chat, though the read time it would compare
    /// them with came from a read on another device since the link went: they're dated as they
    /// arrive, not when they were said, so some may be what was read there. The full load decides.
    func opensOnReplayedDates(missed: [GatewayEvent]) -> Bool {
        guard placesLineAfterLoad, isVisible, !missed.isEmpty, let since = readBeforeLoad, since != .distantFuture,
            let detachedAt, since > detachedAt, newLine?.isReturnPoint != true
        else { return false }
        return state.items.contains { $0.isNews && ($0.date ?? .distantPast) > since }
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
        if let since = readBeforeLoad, date > since {
            readBeforeLoad = date
            traceOpening("chat.read_kept_moved", "chat=\(Trace.tag(contactID)) why=adopted")
        }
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
