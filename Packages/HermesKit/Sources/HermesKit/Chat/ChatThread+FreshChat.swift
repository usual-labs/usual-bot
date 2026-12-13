import Foundation

/// Starting a Bot Chat over, Hermes's own way: its Desktop archives the Bot Chat, which retires the
/// chat's "Bot Chat" name, and the next open makes a new one under that name. Routines, other Bots
/// and the official app follow the new one; the old session stays on the gateway, archived, and
/// reads back by its ID. decisions.md › Starting a chat over.
extension ChatThread {
    /// Whether New Chat is offered: on the gateway's own listener, where archiving retires a Bot
    /// Chat. A chat not attached yet offers it, and says to connect.
    public var offersNewChat: Bool {
        guard retireChat != nil else { return false }
        return !isAttached || queuesOnGateway || isDemo
    }

    /// Why New Chat can't start now, in words; `nil` when it can.
    public func newChatUnavailable(agentName: String) -> String? {
        if isStartingNewChat { return String(localized: "A new chat is starting.") }
        guard phase == .ready, isAttached else {
            return String(localized: "Connect to your gateway to start a new chat.")
        }
        // What Hermes holds for this session would be left behind in it, so it ends first.
        if state.isRunning || isBusy || isRewinding {
            return String(localized: "\(agentName) is still working. Start a new chat once it's done, or stop it.")
        }
        if activity == .needsYou {
            return String(localized: "\(agentName) is waiting for you. Answer it first.")
        }
        if queue.contains(where: { !$0.isHeld && $0.outbox == nil }) {
            return String(localized: "Messages are waiting to go. Send or remove them first.")
        }
        return nil
    }

    /// Retires this chat on the gateway and opens the Bot's new one. The Bot no longer sees what
    /// was said; this device keeps the old chat in `earlierChats`, readable from the profile.
    /// Throws `FreshChatError.unavailable` with the reason when it can't start now, as when the
    /// Bot got busy between asking and confirming.
    public func startNewChat(agentName: String) async throws {
        guard offersNewChat, let retireChat else { throw FreshChatError.unsupported }
        if let reason = newChatUnavailable(agentName: agentName) { throw FreshChatError.unavailable(reason) }
        var id = storedSessionID
        if id == nil, isDemo { id = "demo-earlier-\(contactID)-\(UUID().uuidString.prefix(8))" }
        guard let id else { throw GatewayError.invalidResponse }
        let earlier = EarlierChat(
            id: id, endedAt: .now, startedAt: state.items.lazy.compactMap(\.date).first,
            preview: sidebar.line?.text)
        isStartingNewChat = true
        defer {
            isStartingNewChat = false
            // What was written meanwhile waited in the outbox; if the chat stayed, it goes now.
            flushOutbox()
        }
        try await retireChat(id)
        startedOver(from: earlier)
    }

    /// The chat on screen was retired, here or on another device: it's kept as an earlier chat,
    /// and what belonged to it goes. Messages held on this device stay, for the new chat.
    func startedOver(from earlier: EarlierChat) {
        if !earlierChats.contains(where: { $0.id == earlier.id }) { earlierChats.insert(earlier, at: 0) }
        clearForNewChat()
        // The demo has no session to let go of: the same pretend one carries on.
        if isDemo {
            chatRetired?(earlier, nil)
            return
        }
        let closing = release()
        storedSessionID = nil
        lastSessionID = nil
        seqEpoch = nil
        seqKnown = false
        lastSeq = 0
        chatRetired?(earlier, closing)
    }

    /// `session.updated` saying this chat was archived: another device (or the official app)
    /// started it over, or archived it. Either way Hermes has retired it, so this device opens the
    /// Bot's new chat too. `false` for any other update.
    func retiredElsewhere(_ payload: JSONValue) -> Bool {
        let archived = payload["archived"]?.boolValue ?? payload["result"]?["archived"]?.boolValue
        guard archived == true, !isStartingNewChat, let stored = storedSessionID else { return false }
        startedOver(from: EarlierChat(id: stored, endedAt: .now, preview: sidebar.line?.text))
        return true
    }

    /// An earlier chat's messages, read from the gateway.
    public func transcript(of earlier: EarlierChat) async throws -> EarlierTranscript {
        guard let readEarlier else { throw GatewayError.disconnected }
        return try await readEarlier(earlier)
    }
}
