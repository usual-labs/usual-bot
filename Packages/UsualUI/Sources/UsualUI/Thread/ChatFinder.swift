import HermesKit
import SwiftUI
import os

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
    /// Where the settings that change what's drawn are kept; tests give their own.
    @ObservationIgnored var settings = UserDefaults.standard
    /// The chat read for Find, off the main thread.
    @ObservationIgnored private var index = FindIndex()
    /// The search under way. A newer query's search replaces it, and its result is dropped.
    @ObservationIgnored private var search: Task<Void, Never>?
    /// A search hasn't answered yet.
    @ObservationIgnored private var isPending = false
    /// A search has answered since the chat was opened or what it draws changed: the first one
    /// reads every message, and the bar says it's searching meanwhile. Later ones don't.
    @ObservationIgnored private var hasRead = false
    /// Settings that change what a message draws (`FindText.Drawing`), as the index last read them.
    @ObservationIgnored private var drawing: FindText.Drawing?
    private(set) var isSearching = false
    /// The rows built in each chat (`FindMark`): typing shows a match only where its row is built,
    /// as building the rows down to one far up takes seconds in a long chat.
    @ObservationIgnored private var built: [Contact.ID: Set<Int>] = [:]
    /// `matches`, to look up, and the one shown: not observed, so reading a row's mark doesn't
    /// tie the row to every match.
    @ObservationIgnored private var marked: Set<Int> = []
    @ObservationIgnored private var shownMatch: Int?
    /// Each built row's mark, which only that row observes: a query redraws the rows whose
    /// marks change, and no others.
    @ObservationIgnored private var rowMarks: [Int: RowMark] = [:]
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
        index = FindIndex()
        hasRead = false
        rowMarks = [:]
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
        search?.cancel()
        search = nil
        isPending = false
        isSearching = false
        isFinding = false
        query = ""
        publish([], for: "", keeping: nil)
    }

    /// The query changed: the count follows as soon as it's found, and the chat moves once
    /// typing pauses, if the newest match's row is built. Typing never builds rows: one further
    /// up waits for Return, ⌘G or the bar's arrows, which go to it rather than past it.
    func queryChanged() {
        soon?.cancel()
        showsSoon = false
        refresh(keeping: false) { [weak self] in
            guard let self, !matches.isEmpty else { return }
            showsSoon = true
            guard isBuilt(matches[current]) else { return }
            soon = Task {
                try? await Task.sleep(for: .milliseconds(300))
                guard !Task.isCancelled else { return }
                showsSoon = false
                showCurrent()
            }
        }
    }

    /// The chat changed under the bar, or how it's drawn did: the same match stays current when
    /// it's still there.
    func itemsChanged() {
        guard isFinding else { return }
        refresh(keeping: true)
    }

    /// The next match further back (`by: 1`, Return or ⌘G) or forward (`by: -1`), wrapping round.
    /// Straight after typing, it waits for the search to answer.
    func step(by step: Int) {
        if isPending, let search {
            Task {
                await search.value
                self.step(by: step)
            }
            return
        }
        guard !matches.isEmpty else { return }
        soon?.cancel()
        // Return straight after typing shows the match it was about to, not the one after.
        if showsSoon {
            showsSoon = false
        } else {
            current = ((current + step) % matches.count + matches.count) % matches.count
            markRows([])
        }
        showCurrent()
    }

    /// Whether `item` holds the phrase found; the current match is told apart. A row reading it
    /// observes its own mark only.
    func mark(of item: Int) -> FindMark.Kind? {
        rowMark(item).kind
    }

    /// How the phrase found is marked in `item`'s text: strongly in the message shown, softly in
    /// the others. Find steps message by message, so every place it is in the one shown is
    /// marked strongly. `nil` while Find is closed.
    func highlight(of item: Int) -> FindHighlight? {
        let mark = rowMark(item)
        return mark.kind.map { FindHighlight(query: mark.query, isCurrent: $0 == .current) }
    }

    /// "3 of 12", "No matches", "Searching…" while a chat is read for the first time, or nothing
    /// while the query is too short.
    var countText: String {
        guard FindPhrase(query) != nil else { return "" }
        if isSearching { return String(localized: "Searching…") }
        guard !matches.isEmpty else { return String(localized: "No matches") }
        return String(localized: "\(current + 1) of \(matches.count)")
    }

    /// Waits for the search under way, for tests.
    func searched() async {
        while isPending, let search { await search.value }
    }

    /// Tests hear each row built (`true`) or taken away, by the pane's finder (a room's is its
    /// own), its chat and its item.
    static var heard: ((ChatFinder, Contact.ID, Int, Bool) -> Void)?

    /// A row of `chat` was built (`shown`) or taken away.
    func row(_ item: Int, in chat: Contact.ID?, shown: Bool) {
        guard let chat = chat ?? self.chat else { return }
        Self.heard?(self, chat, item, shown)
        if shown { built[chat, default: []].insert(item) } else { built[chat]?.remove(item) }
    }

    /// The rows of `chat` built now, for tests.
    func builtRows(in chat: Contact.ID) -> Set<Int> { built[chat] ?? [] }

    private func isBuilt(_ item: Int) -> Bool {
        chat.flatMap { built[$0]?.contains(item) } ?? false
    }

    /// How many messages Find has read in this chat, and how many on the main thread, for tests.
    func messagesRead() async -> (all: Int, onMain: Int) {
        (await index.reads, await index.readsOnMain)
    }

    /// Finds again, off the main thread; `keeping` stays on the match shown, otherwise it starts
    /// at the newest. `then` runs once the matches are in, unless a newer search came first.
    private func refresh(keeping: Bool, then: (() -> Void)? = nil) {
        let shown = keeping && matches.indices.contains(current) ? matches[current] : nil
        search?.cancel()
        let query = query
        guard FindPhrase(query) != nil else {
            search = nil
            isPending = false
            isSearching = false
            publish([], for: query, keeping: nil)
            return
        }
        let items = items()
        let drawing = FindText.Drawing.now(in: settings)
        if drawing != self.drawing {
            self.drawing = drawing
            hasRead = false
        }
        // Reading a chat takes a while; finding in one already read doesn't, nor does reading
        // a message that came in.
        if !hasRead, !isSearching { isSearching = true }
        isPending = true
        let index = index
        search = Task { [weak self] in
            let found = await index.matches(query, in: items, drawing: drawing)
            guard let self, !Task.isCancelled else { return }
            isPending = false
            hasRead = true
            if isSearching { isSearching = false }
            publish(found, for: query, keeping: shown)
            then?()
        }
    }

    /// Shows what a search found: the count, the rail, and the marks of the rows they change.
    private func publish(_ found: [Int], for query: String, keeping shown: Int?) {
        Trace.verbose("ui.find", "matches=\(found.count) chars=\(query.count)")
        if found != matches { matches = found }
        let before = marked
        marked = Set(found)
        self.found = query
        let now = shown.flatMap { found.firstIndex(of: $0) } ?? 0
        if now != current { current = now }
        markRows(before.union(marked))
    }

    /// Brings the marks of `items` and of the match shown, before and now, up to date: the
    /// matches, never the whole chat. Only a row whose mark changed is told.
    private func markRows(_ items: Set<Int>) {
        let before = shownMatch
        shownMatch = matches.indices.contains(current) ? matches[current] : nil
        for item in items.union([before, shownMatch].compactMap(\.self)) {
            guard let mark = rowMarks[item] else { continue }
            let kind = kind(of: item)
            let query = kind == nil ? "" : found
            if mark.kind != kind { mark.kind = kind }
            if mark.query != query { mark.query = query }
        }
    }

    private func kind(of item: Int) -> FindMark.Kind? {
        guard isFinding, marked.contains(item) else { return nil }
        return item == shownMatch ? .current : .match
    }

    /// `item`'s mark, made when its row first asks.
    private func rowMark(_ item: Int) -> RowMark {
        if let mark = rowMarks[item] { return mark }
        let kind = kind(of: item)
        let mark = RowMark(kind: kind, query: kind == nil ? "" : found)
        rowMarks[item] = mark
        return mark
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

/// One row's Find mark, observed by that row alone (`ChatFinder.mark(of:)`).
@MainActor @Observable final class RowMark {
    var kind: FindMark.Kind?
    var query: String

    init(kind: FindMark.Kind?, query: String) {
        self.kind = kind
        self.query = query
    }
}

/// One chat read for Find, off the main thread: each message's texts (`FindText`) parsed once and
/// again only when it changes, so after the first search in a chat a keystroke parses nothing.
/// Its log says how long each took, in numbers only, so a slow Find shows in Console.
actor FindIndex {
    private var index = ChatFind.Index()
    /// What the index was read with: read again when it changes.
    private var drawing: FindText.Drawing?
    /// Messages read (each a parse, for a reply), and how many of those on the main thread.
    private(set) var reads = 0
    private(set) var readsOnMain = 0
    private static let log = Logger(subsystem: "UsualBot", category: "find")

    /// A newer query cancels this one's task, and the read stops between messages.
    func matches(_ query: String, in items: [TranscriptItem], drawing: FindText.Drawing) -> [Int] {
        if drawing != self.drawing {
            self.drawing = drawing
            index = ChatFind.Index()
        }
        let start = ContinuousClock.now
        let found = index.matches(
            query, in: items, texts: { FindText.texts(of: $0, drawing: drawing) }, stop: { Task.isCancelled })
        reads += index.lastRead
        if Thread.isMainThread { readsOnMain += index.lastRead }
        let ms = Int((ContinuousClock.now - start) / .milliseconds(1))
        if index.lastRead > 0 {
            Self.log.info("find.index ms=\(ms, privacy: .public) messages=\(self.index.lastRead, privacy: .public)")
        }
        Self.log.info("find.query ms=\(ms, privacy: .public) matches=\(found.count, privacy: .public)")
        return found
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
        ZStack {
            // Something to appear when there's no mark.
            Color.clear.frame(width: 0, height: 0)
            mark
        }
        // Tells Find which rows are built, in whichever chat (`ChatFinder.row`).
        .onAppear { finder?.row(item, in: chatContact?.id, shown: true) }
        .onDisappear { finder?.row(item, in: chatContact?.id, shown: false) }
    }

    @ViewBuilder private var mark: some View {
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
