import Foundation

/// Writing while the gateway is out of reach. A message sent then waits in the outbox (`Outbox`),
/// on this device, and goes out once the chat is attached again, one at a time in the order written.
///
/// It's sent under its own ID for good, so a try that doesn't hear back can be made again: on the
/// gateway's own listener `prompt.submit` answers a second try of an ID with the first one's receipt
/// (`docs/agents/canonical-protocol.md`), and a message goes out as a queued one does, behind a
/// reply that's running. The entry leaves the outbox only once the gateway has answered; an app
/// that ends in between sends it again under the same ID. The dashboard has no such ID, so there a
/// try that may have gone out is left for you to decide (`OutboxMessage.Status.unsure`).
extension ChatThread {
    /// A message written now is kept to send later: the chat is showing but isn't attached, or
    /// messages written earlier still wait, which a new one mustn't pass.
    public var canHold: Bool {
        guard let outbox, phase == .ready else { return false }
        return !isAttached || !outbox[contactID].isEmpty
    }

    /// What waits to be sent, in the order written. A message being handed to the gateway shows in
    /// the queue instead (`submitToQueue`), where it stays until the gateway has it.
    public var outgoing: [OutboxMessage] {
        let handedOver = Set(queue.map(\.id))
        return (outbox?[contactID] ?? []).filter { !handedOver.contains($0.id) }
    }

    /// A message that wasn't sent holds up what's written after it, until you try it again or
    /// remove it.
    public var isHeldUp: Bool { outbox?[contactID].first?.blocksTheRest == true }

    func hold(_ text: String) {
        outbox?.append(OutboxMessage(text: text), to: contactID)
        sendOutboxSoon()
    }

    // MARK: - Your actions

    /// Takes a waiting message out and puts its text in the message box.
    public func edit(_ message: OutboxMessage) {
        guard outgoing.contains(message) else { return }
        outbox?.remove(message.id, from: contactID)
        prefill = message.text
        sendOutboxSoon()
    }

    public func remove(_ message: OutboxMessage) {
        guard outgoing.contains(message) else { return }
        outbox?.remove(message.id, from: contactID)
        sendOutboxSoon()
    }

    /// Sends a message that wasn't sent again, and the ones behind it.
    public func retry(_ message: OutboxMessage) {
        guard message.blocksTheRest, outgoing.contains(message) else { return }
        outbox?.setStatus(.waiting, of: message.id, in: contactID)
        sendOutboxSoon()
    }

    // MARK: - Sending

    func sendOutboxSoon() {
        guard canSend, outbox?[contactID].isEmpty == false else { return }
        Task { await sendOutbox() }
    }

    /// Sends what waits, oldest first and one at a time, until it's all gone, one is turned down or
    /// left in doubt, or the link drops.
    func sendOutbox() async {
        guard !isSendingOutbox, let outbox else { return }
        isSendingOutbox = true
        defer { isSendingOutbox = false }
        let generation = outbox.generation
        while canSend, outbox.generation == generation, let next = outbox[contactID].first {
            if next.blocksTheRest { return }
            // The dashboard can't tell a second try from a new message. Reaching this on a try left
            // from before the app ended, or the link dropped, it may already be there.
            if next.status == .sending, !queuesOnGateway {
                outbox.setStatus(.unsure, of: next.id, in: contactID)
                return
            }
            // A reply running takes no second message on the dashboard: this goes when it ends.
            if state.isRunning, !queuesOnGateway { return }
            guard await deliver(next, from: outbox) else { return }
        }
    }

    /// `true` once the gateway has the message and it's left the outbox.
    private func deliver(_ message: OutboxMessage, from outbox: Outbox) async -> Bool {
        // Written down first: if the app ends mid-try, the next launch knows there was one.
        outbox.setStatus(.sending, of: message.id, in: contactID)
        do {
            if queuesOnGateway {
                let item = QueuedMessage(id: message.id, text: message.text)
                if !queue.contains(where: { $0.id == item.id }) { queue.append(item) }
                do {
                    try await submitToQueue(item)
                } catch {
                    queue.removeAll { $0.id == item.id && $0.isSending }
                    throw error
                }
            } else {
                try await sendWithoutID(message.text)
            }
            outbox.remove(message.id, from: contactID)
            return true
        } catch {
            if GatewayError.turnsDownMessage(error) {
                outbox.setStatus(.rejected(AppModel.describe(error)), of: message.id, in: contactID)
            } else if case GatewayError.rpc = error {
                // Not now. The next roster read tries again.
                outbox.setStatus(.waiting, of: message.id, in: contactID)
            } else {
                // No answer. A second try under the same ID is safe on the gateway's own listener.
                outbox.setStatus(queuesOnGateway ? .waiting : .unsure, of: message.id, in: contactID)
            }
            return false
        }
    }

    /// The dashboard's `prompt.submit`: the message shows at once, as one sent in the chat does, and
    /// is taken off the screen again if the gateway doesn't get it.
    private func sendWithoutID(_ text: String) async throws {
        guard let sessionID, let channel = channel() else { throw GatewayError.disconnected }
        state.sendLocally(text)
        let shown = state.items.last?.id
        do {
            _ = try await channel.call(
                "prompt.submit", params: ["session_id": .string(sessionID), "text": .string(text)])
        } catch {
            if let shown { state.rewind(from: shown) }
            throw error
        }
    }
}
