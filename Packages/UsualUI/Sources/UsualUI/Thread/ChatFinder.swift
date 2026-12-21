import HermesKit
import SwiftUI

/// Finding and jumping within the open chat or room: Find (⌘F), the rail and Go To, your own
/// messages (⌥↑ and ⌥↓), a quote's original and back, and the pinned messages. One per pane.
/// Every jump goes the way a search result's does (`MessageJump`), so it's shown, kept built and
/// outlined the same way. It reaches only what's loaded: Hermes's `/messages/around` would load
/// more, and isn't used yet (`improvement-ideas.md`).
@MainActor @Observable final class ChatFinder {
    /// The chat or room this is finding in.
    private(set) var chat: Contact.ID?
    /// The find bar is open.
    private(set) var isFinding = false
    var query = ""
    /// The items that hold the phrase (`FindPhrase`), newest first.
    private(set) var matches: [Int] = []
    /// Which of `matches` is shown, from 0 (the newest).
    private(set) var current = 0
    /// The query `matches` were found for. The field's words run ahead of it as you type, until
    /// they're found again, so the words marked in the messages are never the new ones in the old.
    private var found = ""
    /// Goes up when ⌘F asks for the field again while the bar is open.
    private(set) var focusRequests = 0
    /// A jump for the conversation to take (`jumpTaken`).
    private(set) var jump: MessageJump?
    /// Your message a quote was followed from, to go back to.
    private(set) var back: Int?
    /// What the way back says: "Back to your message", or to the reply a room quote came from.
    private(set) var backLabel = ""

    /// A line saying a jump couldn't happen, for a moment.
    private(set) var notice: String?
    /// Which pin the pinned bar shows, from 0 (the one pinned last).
    var pinShown = 0
    /// iPhone: Go To, the chat's days and your messages, is open.
    var showsOutline = false

    /// The chat's items as they are now; the pane sets it.
    @ObservationIgnored var items: () -> [TranscriptItem] = { [] }
    @ObservationIgnored private var index = ChatFind.Index()
    /// `matches`, to look up.
    private var marked: Set<Int> = []
    /// Where the last jump went: your previous and next messages count from there.
    @ObservationIgnored private var cursor: Int?
    @ObservationIgnored private var soon: Task<Void, Never>?
    /// The newest match is waiting to be shown once typing pauses (`queryChanged`).
    @ObservationIgnored private var showsSoon = false
    @ObservationIgnored private var noticeEnds: Task<Void, Never>?

    /// Starts over for another chat: the bar closes and the way back goes.
    func show(_ chat: Contact.ID) {
        guard chat != self.chat else { return }
        self.chat = chat
        close()
        back = nil
        cursor = nil
        jump = nil
        pinShown = 0
        showsOutline = false
        notice = nil
        index = ChatFind.Index()
    }

    // MARK: Find

    func open() {
        focusRequests += 1
        guard !isFinding else { return }
        isFinding = true
        refresh(keeping: false)
    }

    func close() {
        soon?.cancel()
        isFinding = false
        query = ""
        matches = []
        marked = []
        found = ""
        current = 0
    }

    /// The query changed: the count follows at once, and the chat moves once typing pauses.
    func queryChanged() {
        refresh(keeping: false)
        soon?.cancel()
        showsSoon = !matches.isEmpty
        guard showsSoon else { return }
        soon = Task {
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            showsSoon = false
            showCurrent()
        }
    }

    /// The chat changed under the bar: the same match stays current when it's still there.
    func itemsChanged() {
        guard isFinding else { return }
        refresh(keeping: true)
    }

    /// The next match further back (`by: 1`, Return or ⌘G) or forward (`by: -1`), wrapping round.
    func step(by step: Int) {
        guard !matches.isEmpty else { return }
        soon?.cancel()
        // Return straight after typing shows the match it was about to, not the one after.
        if showsSoon {
            showsSoon = false
        } else {
            current = ((current + step) % matches.count + matches.count) % matches.count
        }
        showCurrent()
    }

    /// Whether `item` holds the phrase found; the current match is told apart.
    func mark(of item: Int) -> FindMark.Kind? {
        guard isFinding, marked.contains(item) else { return nil }
        return matches.indices.contains(current) && matches[current] == item ? .current : .match
    }

    /// How the phrase found is marked in `item`'s text: strongly in the message shown, softly in
    /// the others. Find steps message by message, so every place it is in the one shown is
    /// marked strongly. `nil` while Find is closed, having read only `isFinding`.
    func highlight(of item: Int) -> FindHighlight? {
        mark(of: item).map { FindHighlight(query: found, isCurrent: $0 == .current) }
    }

    /// "3 of 12", "No matches", or nothing while the query is too short.
    var countText: String {
        guard FindPhrase(query) != nil else { return "" }
        guard !matches.isEmpty else { return String(localized: "No matches") }
        return String(localized: "\(current + 1) of \(matches.count)")
    }

    /// Finds again; `keeping` stays on the match shown, otherwise it starts at the newest.
    private func refresh(keeping: Bool) {
        let shown = keeping && matches.indices.contains(current) ? matches[current] : nil
        matches = index.matches(query, in: items(), texts: FindText.texts(of:))
        marked = Set(matches)
        found = query
        current = shown.flatMap { matches.firstIndex(of: $0) } ?? 0
    }

    private func showCurrent() {
        guard matches.indices.contains(current) else { return }
        go(to: matches[current])
    }

    // MARK: Jumps

    /// Shows `item`, outlined for a moment.
    func go(to item: Int) {
        guard let chat else { return }
        cursor = item
        jump = MessageJump(contactID: chat, itemID: item)
    }

    /// The conversation took the jump.
    func jumpTaken() {
        jump = nil
    }

    /// Your message before (`by: -1`) or after (`by: 1`) the last place a jump went; from the end
    /// when nothing has jumped yet. `false` when there's none that way.
    @discardableResult func stepYours(by step: Int) -> Bool {
        // By place in the chat, not ID: a prompt from another device or the queue can have a newer
        // ID than the reply after it.
        let items = items()
        let yours = items.indices.filter { items[$0].isYours }
        let from = cursor.flatMap { id in items.firstIndex { $0.id == id } }
        let target: Int? =
            if let from {
                (step < 0 ? yours.last(where: { $0 < from }) : yours.first(where: { $0 > from }))
                    .map { items[$0].id }
            } else {
                step < 0 ? yours.last.map { items[$0].id } : nil
            }
        guard let target else {
            say(
                step < 0
                    ? String(localized: "No earlier message of yours is loaded here.")
                    : String(localized: "No later message of yours."))
            return false
        }
        go(to: target)
        return true
    }

    /// Follows a quote in your message `from` to the message it came from, and offers the way back.
    func follow(quote: String, from item: Int?) {
        guard let original = ChatFind.original(ofQuote: quote, before: item, in: items()) else {
            say(String(localized: "The quoted message isn't loaded here."))
            return
        }
        back = item
        backLabel = String(localized: "Back to your message")
        go(to: original)
    }

    /// Follows a room reply's quote to the message it answers (`RoomReplies`), and offers the way back.
    func follow(original: Int, from reply: Int, label: String = String(localized: "Back to the reply")) {
        back = reply
        backLabel = label
        go(to: original)
    }

    /// Back to the message a quote was followed from.
    func goBack() {
        guard let back else { return }
        self.back = nil
        go(to: back)
    }

    func dropBack() {
        back = nil
    }

    /// Shows a pin, or says it isn't loaded here.
    func go(to pin: PinnedMessage) {
        guard let item = pin.itemID(in: items()) else {
            say(String(localized: "That pinned message isn't loaded here."))
            return
        }
        go(to: item)
    }

    /// Says `text` for a few seconds, and to VoiceOver.
    func say(_ text: String) {
        notice = text
        AccessibilityNotification.Announcement(text).post()
        noticeEnds?.cancel()
        noticeEnds = Task {
            try? await Task.sleep(for: .seconds(3))
            guard !Task.isCancelled else { return }
            notice = nil
        }
    }
}

extension EnvironmentValues {
    /// The open chat's or room's `ChatFinder`, for its messages to mark matches and follow quotes.
    @Entry var chatFinder: ChatFinder? = nil
}

/// A bar in the margin beside a message Find matched: solid for the one shown, paler for the rest.
/// A view of its own, so a new query redraws these and not the messages.
struct FindMark: View {
    enum Kind { case match, current }

    let item: Int
    @Environment(\.chatFinder) private var finder
    @Environment(\.chatContact) private var chatContact

    var body: some View {
        // A chat kept out of sight numbers its items too: only the open one's are marked.
        if let finder, chatContact == nil || chatContact?.id == finder.chat, let kind = finder.mark(of: item) {
            Capsule()
                .fill(Theme.foundBorder.opacity(kind == .current ? 1 : 0.45))
                .frame(width: kind == .current ? 4 : 3)
                .padding(.vertical, 4)
                .offset(x: -(ThreadPane.contentMargin / 2 + 2))
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
    }
}

/// Pin and Unpin in a message's menu. Kept with the chat's draft on this device: Hermes has no
/// pins, so another device doesn't see them.
struct MessagePins {
    let isPinned: (TranscriptItem) -> Bool
    let toggle: (TranscriptItem) -> Void

    /// Messages and what a routine or background task sent, not tool lines or notices.
    func canPin(_ item: TranscriptItem) -> Bool {
        switch item.content {
        case .user, .assistant, .member, .routine, .background: true
        default: false
        }
    }

    /// Pins kept in `drafts` for `chat`; `author` names who wrote a message, for the pinned bar.
    @MainActor static func kept(
        in drafts: Drafts?, chat: Contact.ID, author: @escaping (TranscriptItem) -> String
    ) -> MessagePins? {
        guard let drafts else { return nil }
        return MessagePins(
            isPinned: { item in drafts[pins: chat].contains { $0.isPin(of: item) } },
            toggle: { item in
                var pins = drafts[pins: chat]
                if let index = pins.firstIndex(where: { $0.isPin(of: item) }) {
                    pins.remove(at: index)
                    AccessibilityNotification.Announcement(String(localized: "Unpinned")).post()
                } else if let pin = PinnedMessage(item, author: author(item)) {
                    pins.append(pin)
                    AccessibilityNotification.Announcement(String(localized: "Pinned")).post()
                }
                drafts[pins: chat] = pins
            })
    }
}
