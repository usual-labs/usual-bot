import Foundation

/// A turn the gateway was running when it stopped: a crash or a restart. Hermes can't tell
/// whether it finished, never runs it again, and holds the chat's queue behind it until someone
/// lets it go (`prompt.resolve_unknown`), here or in the official app.
public struct LostTurn: Identifiable, Equatable, Sendable {
    /// The gateway's admission ID.
    public let id: String
    /// What was asked, without its files; empty for a picture sent alone.
    public let text: String
    let generation: Int?

    init(id: String, text: String, generation: Int? = nil) {
        self.id = id
        self.text = text
        self.generation = generation
    }

    /// A `pending` row listed `unknown`.
    init?(_ row: JSONValue) {
        guard let id = row["admission_id"]?.stringValue?.nonBlank else { return nil }
        self.init(id: id, text: row["text"]?.stringValue ?? "", generation: row["execution_generation"]?.intValue)
    }
}

/// What to do about a turn that ended without a whole reply (`TurnFailure`), and about one the
/// gateway lost (`LostTurn`).
extension ChatThread {
    /// Hermes's plain continue turn, which Hermes's own apps send to carry on a cut-off reply.
    /// `prompt.resume_queue` releases a queue a Stop held on the gateway, which this app never
    /// asks for, and `session.resume_progress` is about loading a chat, so neither applies.
    public static let carryOnText = "continue"

    /// Your message the failed turn answered, when it was one: Try Again sends it again. A turn
    /// Hermes started itself (a routine's result, another Bot's message, a goal's next step) has
    /// none.
    public var failedMessage: TranscriptItem? {
        guard let failure = state.failure, let last = lastSent,
            let index = state.items.firstIndex(where: { $0.id == last.id }),
            state.items[(index + 1)...].contains(where: { $0.id == failure.noticeID })
        else { return nil }
        let after = state.items[(index + 1)...]
        if after.contains(where: {
            switch $0.content {
            case .result, .routine, .botMessage, .botAnswer: true
            default: $0.content == .notice(GatewayTurn.goalStep)
            }
        }) {
            return nil
        }
        return last
    }

    /// Why the failure's button can't run right now, in words; `nil` when it can.
    public var failureActionUnavailable: String? {
        guard let failure = state.failure else { return nil }
        let noMessage = String(localized: "There's no message of yours to send again. Write to the Bot instead.")
        switch failure.action() {
        case .signInAgain, .updateKey, .setUpModel:
            // Off the Webapp the card offers Try Again instead, where it can't open the Model page.
            if hermesPage(for: failure) != nil { return nil }
            return failedMessage == nil ? noMessage : tryAgainUnavailable
        case .tryAgain:
            return failedMessage == nil ? noMessage : tryAgainUnavailable
        case .tryAgainAt:
            // It goes later, so being offline or busy now doesn't matter.
            return failedMessage == nil ? noMessage : nil
        case .carryOn, .switchModel:
            return canSend ? nil : String(localized: "Not connected to the gateway. Try again once it's back.")
        case .openBilling, nil:
            return nil
        }
    }

    /// The page in Hermes's own Webapp where a sign-in or key is fixed: Settings › Providers, or
    /// Keys with the key's row. `nil` off the Webapp, where the dashboard has no such page.
    public func hermesPage(for failure: TurnFailure) -> URL? {
        guard servesWebapp, let base = gateway?()?.baseURL else { return nil }
        let route: String
        switch failure.reason {
        case .signIn(true, let key?):
            let name = key.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? key
            route = "settings?tab=keys&key=" + name
        case .signIn(true, nil): route = "settings?tab=keys"
        case .signIn(false, _): route = "settings?tab=providers"
        default: return nil
        }
        // The Webapp routes after `#`.
        var root = base.absoluteString
        while root.hasSuffix("/") { root.removeLast() }
        return URL(string: root + "/#/" + route)
    }

    /// Sends your message again, for the reply the failed turn didn't give. A message Hermes
    /// stored is taken back first, the way Edit does, so it isn't in the chat twice.
    public func tryAgainAfterFailure() async {
        cancelRetryAtReset()
        guard state.failure != nil, let message = failedMessage, tryAgainUnavailable == nil else { return }
        let text = Self.editableText(of: message)
        if state.failure?.keepsMessage == true {
            await edit(message, to: text)
        } else {
            send(text)
        }
    }

    /// Asks the Bot to go on from where its reply stopped.
    public func carryOn() {
        guard canSend else { return }
        cancelRetryAtReset()
        send(Self.carryOnText)
    }

    /// Hides the card; the notice it stood for stays.
    public func dismissFailure() {
        cancelRetryAtReset()
        state.clearFailure()
    }

    /// Tries the failed turn again by itself at `date`, when the provider said its limit lifts.
    /// On this device, while the app runs: a phone asleep then tries once it wakes.
    public func tryAgainAt(_ date: Date) {
        retryTimer?.cancel()
        retryAt = date
        retryTimer = Task { [weak self] in
            // sleep-ok: waits for the time the provider named; nothing else says the limit lifted.
            try? await Task.sleep(for: .seconds(max(0, date.timeIntervalSinceNow) + 5))
            guard !Task.isCancelled, let self else { return }
            self.retryAt = nil
            self.retryTimer = nil
            guard case .limit = self.state.failure?.reason else { return }
            // Offline or busy then: the card stays, now with Try Again.
            await self.tryAgainAfterFailure()
        }
    }

    public func cancelRetryAtReset() {
        retryTimer?.cancel()
        retryTimer = nil
        retryAt = nil
    }

    /// A turn ended: a retry waiting for a limit that's no longer on screen is let go.
    func cancelRetryIfStale() {
        guard retryAt != nil else { return }
        if case .limit = state.failure?.reason { return }
        cancelRetryAtReset()
    }

    func announce(_ failure: TurnFailure) {
        alert?(
            AgentAlert(id: UUID().uuidString, kind: .message, subtitle: nil, preview: failure.alertText, urgent: true))
    }

    /// `session.reclaimed`: its `reason` is a word for logs, so it's left out.
    static var reclaimedNotice: String {
        String(
            localized:
                "Hermes closed this chat on the gateway, so it's reconnecting. Your messages are safe; a reply that was running may have stopped."
        )
    }

    // MARK: - Lost turns

    /// Lets go of a turn the gateway lost, so the queue behind it runs. It doesn't run it again:
    /// send it again yourself if you still want an answer.
    public func discard(_ turn: LostTurn) async {
        #if DEBUG
            if channel() == nil {
                lostTurns.removeAll { $0.id == turn.id }
                return
            }
        #endif
        guard let sessionID, let channel = channel() else { return }
        discarding.insert(turn.id)
        lostTurns.removeAll { $0.id == turn.id }
        var params: [String: JSONValue] = ["session_id": .string(sessionID), "admission_id": .string(turn.id)]
        if let generation = turn.generation { params["execution_generation"] = .number(Double(generation)) }
        do {
            _ = try await channel.call("prompt.resolve_unknown", params: .object(params))
        } catch {
            discarding.remove(turn.id)
            if !lostTurns.contains(where: { $0.id == turn.id }) { lostTurns.insert(turn, at: 0) }
            state.addNotice(String(localized: "The lost turn wasn't let go: \(AppModel.describe(error))"))
        }
    }
}
