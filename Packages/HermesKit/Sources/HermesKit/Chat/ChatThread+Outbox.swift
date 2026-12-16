import Foundation

/// Where a message written while the chat couldn't reach the gateway stands.
public enum OutboxState: String, Codable, Sendable {
    /// Waits for the chat to be back, behind any written before it.
    case waiting
    /// On its way to the gateway.
    case sending
    /// The gateway didn't take it: "Not sent", with Retry, Edit and Delete.
    case failed
}

/// What a message waiting to send says under it.
public enum OutboxStatus: Equatable, Sendable {
    /// The chat isn't connected: it goes once it is.
    case waitingForGateway
    /// One written before it wasn't sent, and messages go in order.
    case waitingBehind
    /// A reply runs on a gateway without a queue (the dashboard): it goes when the reply ends.
    case waitingForReply
    /// You stopped the reply before it: it goes with your next message, or Send.
    case heldByStop
    case sending
    /// With why, in the gateway's words.
    case notSent(String)
}

/// The outbox: messages written while the gateway can't be reached or the chat is reconnecting.
/// They wait in `queue`, after what waits on the gateway, show at the end of the chat, and go in
/// order once the chat is back, as messages of their own: on the gateway's listener they join its
/// queue (`admit`), under the ID they were written with, so a try that went unheard can't send one
/// twice; on the dashboard they go one at a time, between replies. A message written while some
/// still wait goes behind them. They're kept on the device beside the drafts (`Drafts`), so they
/// survive quitting. Commands and files don't wait: a command does its work when you send it, and
/// files go up to the gateway before the message, so both stay in the box.
extension ChatThread {
    /// Nothing can go now, but nothing's wrong with the chat: it's opening, reconnecting or starting
    /// over, and a message can wait for it (for the new chat, in the last case).
    public var canHold: Bool { !canSend && (isCatchingUp || isStartingNewChat) }

    /// The messages waiting to send, in the order they'll go.
    public var outbox: [QueuedMessage] { queue.filter { $0.outbox != nil } }

    /// What waits on the gateway, or is held here by Stop: the queue above the message box.
    public var queuedOnGateway: [QueuedMessage] { queue.filter { $0.outbox == nil } }

    public func status(of item: QueuedMessage) -> OutboxStatus? {
        switch item.outbox {
        case nil: return nil
        case .failed: return .notSent(item.failure ?? String(localized: "Your gateway didn't take it."))
        case .sending: return .sending
        case .waiting:
            guard canSend else { return .waitingForGateway }
            let before = queue.prefix { $0.id != item.id }
            if before.contains(where: { $0.outbox == .failed }) { return .waitingBehind }
            if outboxPaused { return .heldByStop }
            if state.isRunning, !queuesOnGateway { return .waitingForReply }
            return .sending
        }
    }

    // MARK: - Your actions

    /// Keeps `text` to send later when it can't go now, or when messages written earlier still
    /// wait: `true` when it's taken care of, kept or refused with a notice.
    func holdForLater(_ text: String) -> Bool {
        guard !text.isEmpty else { return false }
        let behind = queue.contains { $0.outbox != nil }
        guard canHold || (canSend && behind && questionTheBoxAnswers == nil) else { return false }
        if text.hasPrefix("/") {
            // Commands run when you send them, so they don't wait in line.
            guard !canSend else { return false }
            prefill = text
            state.addNotice(
                String(
                    localized:
                        "Commands need the gateway, so this one is back in the box. Send it once you're connected."))
            return true
        }
        queue.append(QueuedMessage(id: UUID().uuidString, text: text, outbox: .waiting))
        heldByYou += 1
        // Something new from you: what Stop held back goes again, before it.
        outboxPaused = false
        flushOutbox()
        #if DEBUG
            comeBackInDemo()
        #endif
        return true
    }

    /// Tries a message that wasn't sent again, in its place: the ones behind it wait for it. For one
    /// Stop held back, sends what waits.
    public func retry(_ item: QueuedMessage) {
        guard let index = queue.firstIndex(where: { $0.id == item.id }), canRetry(queue[index]) else { return }
        queue[index].outbox = .waiting
        queue[index].failure = nil
        outboxPaused = false
        flushOutbox()
    }

    /// Not sent, or held back by Stop.
    public func canRetry(_ item: QueuedMessage) -> Bool {
        item.outbox == .failed || (item.outbox == .waiting && outboxPaused && canSend)
    }

    /// A reply ended: the next message waits for it on the dashboard. One you stopped holds them
    /// back, as Stop holds the queue, until you send something or choose Send.
    func outboxAfterReply(_ payload: JSONValue) {
        if payload["status"]?.stringValue == "interrupted", !outbox.isEmpty {
            outboxPaused = true
            return
        }
        flushOutbox()
    }

    /// Takes a waiting or unsent message out and puts its words in the message box.
    public func editUnsent(_ item: QueuedMessage) {
        guard let index = queue.firstIndex(where: { $0.id == item.id }), canChange(queue[index]) else { return }
        let removed = queue.remove(at: index)
        prefill = removed.text
        flushOutbox()
    }

    /// Deletes a waiting or unsent message; the ones behind it can go.
    public func deleteUnsent(_ item: QueuedMessage) {
        guard let index = queue.firstIndex(where: { $0.id == item.id }), canChange(queue[index]) else { return }
        queue.remove(at: index)
        flushOutbox()
    }

    /// One on its way can't be taken back: the gateway may already have it.
    public func canChange(_ item: QueuedMessage) -> Bool {
        item.outbox == .waiting || item.outbox == .failed
    }

    // MARK: - Sending

    /// Sends what waits, in order, once the chat can. Called on attaching, when a reply ends and
    /// when a message joins the outbox. Stops at a message that wasn't sent: the ones behind it
    /// wait for you to retry or delete it.
    func flushOutbox() {
        guard canSend, !isSendingOutbox, !outboxPaused, let first = queue.first(where: { $0.outbox != nil }),
            first.outbox == .waiting
        else { return }
        #if DEBUG
            if isDemo { return sendDemoOutbox() }
        #endif
        isSendingOutbox = true
        Task {
            defer { isSendingOutbox = false }
            if queuesOnGateway { await admitOutbox() } else { await submitOutbox() }
        }
    }

    /// The gateway's listener: each joins its queue, or starts when nothing runs (`admit`).
    private func admitOutbox() async {
        while canSend, let index = queue.firstIndex(where: { $0.outbox != nil }), queue[index].outbox == .waiting {
            queue[index].outbox = .sending
            if await admit(queue[index]) != nil { return }
        }
    }

    /// The dashboard has no queue and no IDs to send under: one message, between replies. The next
    /// goes when its reply ends.
    /// It stays in the outbox, on disk, as "sending" until the gateway answers, so a quit meanwhile
    /// doesn't lose it; it shows as sent once taken, where its turn began.
    private func submitOutbox() async {
        guard canSend, !state.isRunning, let sessionID = liveSessionID, let channel = channel(),
            let index = queue.firstIndex(where: { $0.outbox != nil }), queue[index].outbox == .waiting
        else { return }
        queue[index].outbox = .sending
        let item = queue[index]
        let start = state.items.count
        state.beginTurn()
        do {
            _ = try await channel.call(
                "prompt.submit", params: ["session_id": .string(sessionID), "text": .string(item.text)])
            queue.removeAll { $0.id == item.id }
            state.insertPrompt(HistoryMessage(role: "user", text: item.text), at: min(start, state.items.count))
        } catch {
            state.endTurnLocally()
            if let back = queue.firstIndex(where: { $0.id == item.id }) { notSent(at: back, error) }
        }
    }

    /// A try that didn't go: back to waiting when the link went, "Not sent" with why otherwise.
    /// On the gateway's listener a timeout or a restarting Hermes waits too, and tries again
    /// shortly: sent under the same ID, a message the gateway did take can't go twice. The
    /// dashboard has no such ID, so there a timeout is "Not sent", as it may have gone.
    func notSent(at index: Int, _ error: any Error) {
        queue[index].admissionID = nil
        if Self.isTemporary(error, resendable: queuesOnGateway) {
            queue[index].outbox = .waiting
            if case .disconnected = error as? GatewayError { return }
            if case .unreachable = error as? GatewayError { return }
            // The link may still be up, so nothing else would start it again.
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(5))
                self?.flushOutbox()
            }
        } else {
            queue[index].outbox = .failed
            queue[index].failure = AppModel.describe(error)
        }
    }

    /// Errors that say nothing about the message: the link went, the answer didn't come, or Hermes
    /// is restarting. `resendable`: the same message can safely go again.
    nonisolated static func isTemporary(_ error: any Error, resendable: Bool) -> Bool {
        switch error as? GatewayError {
        case .disconnected, .unreachable: return true
        case .timedOut: return resendable
        case .rpc(_, let message):
            return resendable
                && (message == "runtime_draining"
                    || message == CanonicalRefusal.describe("runtime_draining", detail: nil))
        default: return false
        }
    }

    /// Takes in what this device kept from before it quit. One that was on its way waits again:
    /// sent under the same ID, the gateway's listener can't take it twice.
    func restoreOutbox(_ saved: [QueuedMessage]) {
        let known = Set(queue.map(\.id))
        let added = saved.filter { $0.outbox != nil && !known.contains($0.id) }.map { item -> QueuedMessage in
            var item = item
            if item.outbox == .sending { item.outbox = .waiting }
            return item
        }
        guard !added.isEmpty else { return }
        queue += added
        flushOutbox()
    }

    #if DEBUG
        /// The demo: no gateway to queue on, so one at a time, each with its scripted reply.
        private func sendDemoOutbox() {
            guard !state.isRunning, let index = queue.firstIndex(where: { $0.outbox != nil }),
                queue[index].outbox == .waiting
            else { return }
            let item = queue.remove(at: index)
            state.sendLocally(item.text)
            playDemoReply()
        }
    #endif
}
