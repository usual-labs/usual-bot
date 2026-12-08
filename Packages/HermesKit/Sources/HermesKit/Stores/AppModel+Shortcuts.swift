import Foundation

/// Why a Siri or Shortcuts action couldn't do what it was asked, in words for the person who asked.
public enum ShortcutProblem: Error, Equatable, LocalizedError {
    case signedOut
    case offline(String)
    case noSuchChat
    case notABot(String)
    case chatUnavailable(name: String, reason: String)
    case emptyMessage
    /// The reply took longer than a Shortcut can wait; it goes on in the chat.
    case stillReplying(String)
    /// The turn ended without any words to hand back.
    case noReply(name: String, reason: String?)
    case noSuchRoutine
    case routineFailed(String)

    public var errorDescription: String? {
        switch self {
        case .signedOut:
            String(localized: "Usual Bot isn't signed in to a gateway. Open Usual Bot and sign in, then try again.")
        case .offline(let reason):
            String(localized: "Usual Bot couldn't reach your gateway, so nothing was sent. \(reason)")
        case .noSuchChat:
            String(localized: "That Bot or room isn't on this gateway any more. Choose another one.")
        case .notABot(let name):
            String(localized: "\(name) is a room. Choose a Bot for this.")
        case .chatUnavailable(let name, let reason):
            String(localized: "The chat with \(name) couldn't open, so nothing was sent. \(reason)")
        case .emptyMessage:
            String(localized: "There's nothing to send. Add some words and try again.")
        case .stillReplying(let name):
            String(localized: "\(name) is still replying. The answer will be in your chat with \(name).")
        case .noReply(let name, let reason):
            reason.map { String(localized: "\(name) didn't answer: \($0)") }
                ?? String(localized: "\(name) finished without writing an answer. Open the chat to see what it did.")
        case .noSuchRoutine:
            String(localized: "That routine isn't on this gateway any more. Choose another one.")
        case .routineFailed(let reason):
            reason
        }
    }
}

/// How a Shortcut's message went out.
public enum ShortcutDelivery: Equatable, Sendable {
    case sent
    /// A reply was running: it waits in the chat's queue.
    case queued
    /// A reply was running and the gateway keeps no queue: it went into that reply, as typing would.
    case joinedReply
}

/// What Siri, Shortcuts and the Action button do in the app (`App/Shortcuts`). They can run with no
/// window, the iPhone app may even have been launched for them, so each one connects first and
/// follows the same rules as the message box: a message sent while a reply runs joins the queue.
extension AppModel {
    /// How long a Shortcut waits for the gateway and then the chat before giving up.
    static let shortcutConnectLimit: Duration = .seconds(15)

    /// Signs in from the saved sign-in and connects, if the app hasn't yet. On iPhone the app may be
    /// in the background: the link then stays up only until `endShortcut()`.
    public func connectForShortcut() async throws(ShortcutProblem) {
        await restore()
        if isDemo { return }
        guard let auth else { throw .signedOut }
        if linkTask == nil {
            // Away from the screen, `connect` starts the link only while checking in.
            if !isForeground { isCheckingIn = true }
            connect(auth)
        }
        let deadline = ContinuousClock.now + Self.shortcutConnectLimit
        while !link.isOnline, ContinuousClock.now < deadline, !Task.isCancelled {
            if !hasNetwork { throw .offline(String(localized: "This device has no network connection.")) }
            try? await Task.sleep(for: .milliseconds(250))
        }
        guard link.isOnline else {
            if case .offline(let reason) = link { throw .offline(reason) }
            throw .offline(String(localized: "The gateway didn't answer in time."))
        }
    }

    /// Lets go of a link `connectForShortcut()` opened while the app was away, unless you came to the
    /// app meanwhile. Answers whether it did.
    @discardableResult public func endShortcut() -> Bool {
        endWarmUp()
    }

    /// The Bots and rooms a Shortcut can name: the sidebar's, in its order. Hidden Bots aren't offered.
    public var shortcutChats: [Contact] {
        sections.ordered(sidebarContacts)
    }

    /// Reads what the app last knew, signing in from the saved sign-in if it hasn't. For listing Bots,
    /// rooms and routines: it doesn't connect.
    public func loadForShortcut() async {
        await restore()
    }

    // MARK: - Sending

    /// Sends `text` to a Bot or room, as the message box would: while a Bot's reply runs it joins
    /// the queue (or steers the reply, where the gateway keeps no queue). Returns once it's on its way,
    /// and whether it waits behind a reply.
    @discardableResult
    public func sendFromShortcut(_ text: String, to id: Contact.ID) async throws(ShortcutProblem) -> ShortcutDelivery {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { throw .emptyMessage }
        try await connectForShortcut()
        let contact = try await openForShortcut(id)
        if let room = room(for: contact) {
            room.send(text)
            await settle { room.pending.isEmpty }
            return .sent
        }
        let thread = thread(for: contact)
        let running = thread.state.isRunning
        let queued = thread.canQueue
        if queued { thread.enqueue(text) } else { thread.send(text) }
        await settle { !thread.queue.contains(where: \.isSending) }
        return running ? (queued ? .queued : .joinedReply) : .sent
    }

    /// Sends `text` to a Bot and waits up to `limit` for its answer, which it returns as text.
    public func askFromShortcut(
        _ text: String, of id: Contact.ID, within limit: Duration = .seconds(60)
    ) async throws(ShortcutProblem) -> String {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { throw .emptyMessage }
        try await connectForShortcut()
        let contact = try await openForShortcut(id)
        guard contact.kind == .agent else { throw .notABot(contact.name) }
        let thread = thread(for: contact)
        let since = ShortcutAsk(lastID: thread.state.items.last?.id, sentAt: .now)
        if thread.canQueue { thread.enqueue(text) } else { thread.send(text) }
        let deadline = ContinuousClock.now + limit
        while ContinuousClock.now < deadline, !Task.isCancelled {
            let waiting = thread.queue.contains { $0.text == text }
            let items = thread.state.items
            switch Self.answer(to: text, since: since, in: items, isRunning: thread.state.isRunning || waiting) {
            case .waiting: break
            case .answered(let reply): return reply
            case .noAnswer(let notice): throw .noReply(name: contact.name, reason: notice)
            }
            try? await Task.sleep(for: .milliseconds(250))
        }
        throw .stillReplying(contact.name)
    }

    /// Where the chat stood as a Shortcut asked, so an earlier message with the same words isn't
    /// taken for this one.
    struct ShortcutAsk: Sendable {
        let lastID: TranscriptItem.ID?
        let sentAt: Date

        /// Said after the ask: a later item, or, as a reloaded chat numbers its items afresh, one
        /// dated since.
        func isNewer(_ item: TranscriptItem) -> Bool {
            if let lastID, item.id > lastID { return true }
            if lastID == nil { return true }
            return (item.date ?? .distantPast) >= sentAt.addingTimeInterval(-60)
        }
    }

    enum ShortcutAnswer: Equatable {
        case waiting
        case answered(String)
        /// The turn ended with no words; a notice may say why (an error, a stop).
        case noAnswer(String?)
    }

    /// What came back to `sent`: the Bot's words after your latest message with that text, once
    /// nothing runs. Tool steps, notices and the like aren't part of the answer.
    nonisolated static func answer(
        to sent: String, since ask: ShortcutAsk, in items: [TranscriptItem], isRunning: Bool
    ) -> ShortcutAnswer {
        guard !isRunning else { return .waiting }
        let asked = items.lastIndex { item in
            if case .user(let said) = item.content, ask.isNewer(item) {
                let said = said.trimmingCharacters(in: .whitespacesAndNewlines)
                return said == sent || said.hasPrefix(sent + "\n")
            }
            return false
        }
        guard let asked else { return .waiting }
        var words: [String] = []
        var notice: String?
        for item in items[(asked + 1)...] {
            switch item.content {
            case .assistant(let text): if let text = text.nonBlank { words.append(text) }
            case .notice(let text): notice = text
            default: break
            }
        }
        if !words.isEmpty { return .answered(words.joined(separator: "\n\n")) }
        return .noAnswer(notice)
    }

    /// Finds `id` and opens its chat, waiting until it takes messages.
    private func openForShortcut(_ id: Contact.ID) async throws(ShortcutProblem) -> Contact {
        let id = currentID(for: id)
        guard let contact = contacts.first(where: { $0.id == id }) ?? hiddenBots.first(where: { $0.id == id })
        else { throw .noSuchChat }
        if isDemo {
            // The demo's rooms have no service behind them.
            guard contact.kind == .agent else {
                throw .chatUnavailable(
                    name: contact.name, reason: String(localized: "The demo's rooms don't take messages."))
            }
            guard thread(for: contact).canSend else {
                throw .chatUnavailable(
                    name: contact.name, reason: String(localized: "It isn't connected yet. Try again in a moment."))
            }
            return contact
        }
        let deadline = ContinuousClock.now + Self.shortcutConnectLimit
        while ContinuousClock.now < deadline, !Task.isCancelled {
            if let room = room(for: contact) {
                if room.canSend { return contact }
                if !room.driverRunning {
                    throw .chatUnavailable(
                        name: contact.name,
                        reason: String(localized: "The gateway's room service isn't running, so Bots won't answer."))
                }
                if case .failed(let reason) = room.phase { throw .chatUnavailable(name: contact.name, reason: reason) }
            } else if contact.kind == .agent {
                let thread = thread(for: contact)
                if thread.canSend { return contact }
                if case .failed(let reason) = thread.phase {
                    throw .chatUnavailable(name: contact.name, reason: reason)
                }
                if !thread.isOpening, !thread.isAttached { openThread(for: contact) }
            }
            if case .offline(let reason) = link { throw .offline(reason) }
            try? await Task.sleep(for: .milliseconds(250))
        }
        throw .chatUnavailable(name: contact.name, reason: String(localized: "It didn't open in time."))
    }

    /// Gives a message a moment to reach the gateway before a link opened just for it may close:
    /// until `sent` says so, and at least a second, as a Bot's direct send has no receipt here.
    private func settle(_ sent: () -> Bool) async {
        let start = ContinuousClock.now
        while ContinuousClock.now < start + .seconds(8), !Task.isCancelled {
            if ContinuousClock.now >= start + .seconds(1), sent() { return }
            try? await Task.sleep(for: .milliseconds(250))
        }
    }

    // MARK: - Routines

    /// Every Bot's routines, read from the gateway (the app's cache when it can't be reached), for
    /// choosing one in Shortcuts.
    public func routinesForShortcut() async -> [(bot: Contact, routine: Routine)] {
        await restore()
        let bots = shortcutChats.filter { $0.kind == .agent }
        let lists = bots.map { routines(for: $0) }
        await withTaskGroup(of: Void.self) { group in
            for list in lists { group.addTask { await list.refresh() } }
        }
        return zip(bots, lists).flatMap { bot, list in list.routines.map { (bot: bot, routine: $0) } }
    }

    /// Starts a routine now, as Run Now does. The gateway answers only when the run ends, which
    /// can take minutes, so this waits a few seconds for a quick refusal and then leaves it running.
    /// Returns the routine's name.
    public func runRoutineFromShortcut(_ routineID: Routine.ID, of botID: Contact.ID) async throws(ShortcutProblem)
        -> String
    {
        await restore()
        if !isDemo, auth == nil { throw .signedOut }
        let id = currentID(for: botID)
        guard let bot = contacts.first(where: { $0.id == id }) ?? hiddenBots.first(where: { $0.id == id }) else {
            throw .noSuchChat
        }
        let list = routines(for: bot)
        if !list.routines.contains(where: { $0.id == routineID }) { await list.refresh() }
        guard let routine = list.routines.first(where: { $0.id == routineID }) else { throw .noSuchRoutine }
        list.runNow(routine)
        let deadline = ContinuousClock.now + .seconds(3)
        while ContinuousClock.now < deadline, list.running.contains(routine.id), !Task.isCancelled {
            try? await Task.sleep(for: .milliseconds(250))
        }
        if let outcome = list.outcomes[routine.id], !outcome.succeeded { throw .routineFailed(outcome.message) }
        return routine.name
    }
}
