import Foundation

/// Answering from a notification: the same answers and messages as in the chat, so the chat shows
/// them as if given there, but awaited, so the app can say how it went before it goes back to sleep.
extension ChatThread {
    /// Answers the approval or question `response` names, if this chat still shows it. One it
    /// doesn't show is settled: the gateway settles a request on any answer, for every app, so a
    /// request this app can't see is left alone (canonical-protocol.md › Never answer a request the
    /// app doesn't show).
    func answer(_ response: NotificationResponse) async -> NotificationOutcome {
        switch response {
        case .approve(let id, let choice):
            guard let approval = approvals.first(where: { $0.id == id }) else { return .settled }
            guard approval.choices.contains(choice) else {
                return .failed(String(localized: "This approval doesn't offer that. Open the chat to answer it."))
            }
            return await answer(approval, with: choice)?.value ?? .failed(Self.offline)
        case .pick(let id, let index, let shown):
            guard let prompt = questions.first(where: { $0.id == id }) else { return .settled }
            guard prompt.questions.count == 1, let question = prompt.questions.first,
                let choice = NotificationActions.choice(at: index, of: question.choices, shown: shown)
            else {
                return .failed(String(localized: "The question changed. Open the chat to answer it."))
            }
            return await answer(prompt, with: [question.id: [choice]])?.value ?? .failed(Self.offline)
        case .answer(let id, let text):
            guard let prompt = questions.first(where: { $0.id == id }) else { return .settled }
            guard prompt.questions.count == 1, let question = prompt.questions.first else {
                return .failed(String(localized: "The question changed. Open the chat to answer it."))
            }
            // Several may be picked: a typed answer goes as the one pick, as the card sends it.
            return await answer(prompt, with: [question.id: [text]])?.value ?? .failed(Self.offline)
        case .reply(let text):
            return await reply(text)
        }
    }

    /// Sends `text` as a message typed in the chat would go: behind messages written offline, as a
    /// steer while a reply runs, or as the next turn.
    private func reply(_ text: String) async -> NotificationOutcome {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return .done }
        // A command, a side question or the demo: the chat's own way, which isn't awaited.
        if isDemo || text.hasPrefix("/") {
            guard canSend else { return .failed(Self.offline) }
            send(text)
            return .done
        }
        // Messages written offline go first: this one waits behind them, as one typed would.
        if !outbox.isEmpty, holdForLater(text) {
            messageSent?()
            return .done
        }
        guard canSend, let sessionID, let channel = channel() else { return .failed(Self.offline) }
        // A waiting question isn't answered from here: you may not have seen it
        // (`AppModel.answerWhenLoaded` says so first).
        messageSent?()
        if state.isRunning {
            state.steerLocally(text)
            let taken = await deliverSteer(text, sessionID: sessionID, channel: channel)
            return taken ? .done : .failed(Self.notTaken)
        }
        state.sendLocally(text)
        return await submit(text, sessionID: sessionID, channel: channel) ? .done : .failed(Self.notTaken)
    }

    static var offline: String { String(localized: "Usual Bot isn't connected to your gateway right now.") }
    static var notTaken: String { String(localized: "The gateway didn't take it. The chat says why.") }
}
