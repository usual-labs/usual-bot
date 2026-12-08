import Foundation

/// Answering a notification without opening the app: Allow once, Deny, a question's choice or a
/// typed answer, or Reply. The app connects if it isn't, waits for the chat to load with what it's
/// waiting on, and answers there, so the chat shows the answer as if it had been given in it.
extension AppModel {
    /// Answers `response` in `chat` on `gateway`, and says how it went. Returns within `limit`.
    /// On iPhone the caller ends the link afterwards (`endWarmUp()`) if the app is still away.
    public func answer(
        _ response: NotificationResponse, in chat: Contact.ID, on gateway: String?, within limit: Duration
    ) async -> NotificationOutcome {
        await restore()
        if let refusal = notAnswerable(on: gateway) { return .failed(refusal) }
        answeringNotifications += 1
        defer { answeringNotifications -= 1 }
        if !isForeground, !isDemo, let auth {
            isCheckingIn = true
            // Woken for a notification a moment ago: that link carries this too.
            if linkTask == nil { connect(auth) } else { readRosterSoon() }
        }
        let traced = Trace.begin("notification.action", "chat=\(Trace.tag(chat)) action=\(response.traceName)")
        let outcome = await answerWhenLoaded(response, in: chat, within: limit)
        traced.end("outcome=\(outcome.traceName)")
        if !isForeground, let auth { saveCache(for: auth.gateway) }
        return outcome
    }

    /// Why a notification from `gateway` can't be answered here, or `nil` when it can. Answering
    /// on another gateway would switch the app to it, which you didn't ask for.
    private func notAnswerable(on gateway: String?) -> String? {
        if let gateway {
            guard gateways.contains(where: { $0.id == gateway }) else {
                return String(localized: "You've signed out of the gateway it's from.")
            }
            guard gateway == activeGateway?.id else {
                return String(
                    localized: "It's from another gateway than the one Usual Bot has open. Open it to answer.")
            }
        } else if gateways.count > 1 {
            // An older plugin's: it doesn't say which gateway's `default` it means.
            return String(localized: "It doesn't say which gateway it's from. Open Usual Bot to answer.")
        }
        guard isDemo || auth != nil else { return String(localized: "You're signed out. Sign in to answer.") }
        return nil
    }

    /// How long a chat that's loaded waits for a request it doesn't show yet: one asked just
    /// before the notification can still be on its way.
    private static let requestGrace: Duration = .seconds(2)

    private func answerWhenLoaded(
        _ response: NotificationResponse, in chat: Contact.ID, within limit: Duration
    ) async -> NotificationOutcome {
        let deadline = ContinuousClock.now + limit
        var loadedAt: ContinuousClock.Instant?
        while ContinuousClock.now < deadline, !Task.isCancelled {
            if let contact = contacts.first(where: { $0.id == chat }) {
                switch contact.kind {
                case .agent:
                    let chatThread = self.thread(for: contact)
                    if link.isOnline, chatThread.canSend {
                        let loaded = loadedAt ?? .now
                        loadedAt = loaded
                        if !chatThread.isWaiting(on: response), ContinuousClock.now < loaded + Self.requestGrace {
                            break
                        }
                        return await chatThread.answer(response)
                    }
                    openThread(for: contact)
                case .room:
                    // A room's notification carries no request to answer, only Reply.
                    guard case .reply(let text) = response else {
                        return .failed(String(localized: "Open the room to answer."))
                    }
                    if let room = rooms[chat], room.canSend {
                        return await room.post(text)
                            ? .done : .failed(String(localized: "The gateway didn't take it. The room says why."))
                    }
                }
            }
            // sleep-ok: waits for the link and the chat, as `warmUp` does.
            try? await Task.sleep(for: .milliseconds(250))
        }
        let reason = String(localized: "Usual Bot couldn't reach your gateway in time.")
        guard case .reply(let text) = response else { return .failed(reason) }
        // A Bot's chat that's reconnecting keeps it in its outbox, which sends it once it's back.
        if threads[chat]?.holdForLater(text) == true {
            return .failed(reason + " " + String(localized: "It's waiting in the chat and sends once you're connected."))
        }
        keepUnsent(text, in: chat)
        return .failed(reason + " " + String(localized: "Your message is waiting in the chat's message box."))
    }

    /// A reply that never reached the chat, nor its outbox, waits in its message box, so it isn't
    /// lost. One the gateway refused is in the chat already, or back in a room's message box.
    private func keepUnsent(_ text: String, in chat: Contact.ID) {
        let draft = drafts[chat]
        drafts[chat] = draft.isEmpty ? text : draft + "\n\n" + text
        // Now: the app may be suspended before a later write.
        drafts.save()
    }
}

extension ChatThread {
    /// Whether this chat shows the request `response` answers. A reply waits on nothing.
    func isWaiting(on response: NotificationResponse) -> Bool {
        switch response {
        case .approve(let id, _): approvals.contains { $0.id == id }
        case .pick(let id, _, _), .answer(let id, _): questions.contains { $0.id == id }
        case .reply: true
        }
    }
}

extension NotificationResponse {
    var traceName: String {
        switch self {
        case .approve(_, let choice): "approve_\(choice.rawValue)"
        case .pick: "pick"
        case .answer: "answer"
        case .reply: "reply"
        }
    }
}

extension NotificationOutcome {
    var traceName: String {
        switch self {
        case .done: "done"
        case .settled: "settled"
        case .failed: "failed"
        }
    }
}
