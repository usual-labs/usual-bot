import Foundation

/// Writing to a room while the gateway is out of reach: the message waits in the outbox (`Outbox`)
/// and goes out when the room can be reached again, in the order written, one at a time.
///
/// A room takes a message once however often it's sent: `groups.send` files it under `user:` + a
/// hash of its `event_id`. An entry leaves the outbox when its send is answered, or when the
/// room's log already shows it, which is what's left of an app that ended between the two.
extension RoomThread {
    /// The room's ID as the outbox and the drafts know it.
    private var contactID: Contact.ID { RoomSummary.contactID(roomID) }

    /// A message written now is kept to send later: the room is showing but out of reach, or
    /// messages written earlier still wait, which a new one mustn't pass. A room whose service has
    /// stopped is reachable, so it isn't held (`canSend` says why not).
    public var canHold: Bool {
        guard let outbox, phase == .ready else { return false }
        return channel() == nil || !outbox[contactID].isEmpty
    }

    /// What waits to be sent, in the order written. One being sent shows as a pending message.
    public var outgoing: [OutboxMessage] {
        let sending = Set(pending.map(\.id))
        return (outbox?[contactID] ?? []).filter { !sending.contains($0.id) }
    }

    /// A message that wasn't sent holds up what's written after it, until you try it again or
    /// remove it.
    public var isHeldUp: Bool { outbox?[contactID].first?.blocksTheRest == true }

    /// A message waits with nothing in its way, so the room is worth reading to send it.
    var hasMessageToSend: Bool { outbox?[contactID].isEmpty == false && !isHeldUp }

    func hold(_ text: String) {
        outbox?.append(OutboxMessage(text: text), to: contactID)
        sendOutboxSoon()
    }

    // MARK: - Your actions

    /// Takes a waiting message out and puts its text back in the message box.
    public func edit(_ message: OutboxMessage) {
        guard outgoing.contains(message) else { return }
        outbox?.remove(message.id, from: contactID)
        unsent = message.text
        sendOutboxSoon()
    }

    public func remove(_ message: OutboxMessage) {
        guard outgoing.contains(message) else { return }
        outbox?.remove(message.id, from: contactID)
        sendOutboxSoon()
    }

    /// Sends a message that was turned down, and the ones behind it.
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

    /// Sends what waits, oldest first, until it's all gone, one is turned down, or the link drops.
    func sendOutbox() async {
        guard !isSendingOutbox, let outbox else { return }
        isSendingOutbox = true
        defer { isSendingOutbox = false }
        let generation = outbox.generation
        while canSend, outbox.generation == generation, let next = outbox[contactID].first {
            if next.blocksTheRest { return }
            // Already in the log: an earlier try got there, and only its answer was lost.
            if state.seenEventIDs.contains(Self.userEventID(next.id)) {
                outbox.remove(next.id, from: contactID)
                continue
            }
            guard await deliver(next, from: outbox) else { return }
        }
    }

    private func deliver(_ message: OutboxMessage, from outbox: Outbox) async -> Bool {
        guard let channel = channel() else { return false }
        // Written down first: if the app ends mid-try, the next launch looks for it in the log.
        outbox.setStatus(.sending, of: message.id, in: contactID)
        pending.append(PendingMessage(id: message.id, text: message.text, eventID: Self.userEventID(message.id)))
        do {
            _ = try await channel.call(
                "groups.send",
                params: [
                    "room_id": .string(roomID), "event_id": .string(message.id),
                    "payload": ["text": .string(message.text), "thread_id": .string(message.id)],
                ])
            outbox.remove(message.id, from: contactID)
            await sync()
            return true
        } catch {
            pending.removeAll { $0.id == message.id }
            if GatewayError.turnsDownMessage(error) {
                outbox.setStatus(.rejected(AppModel.describe(error)), of: message.id, in: contactID)
            } else {
                // Not now, or no answer: the room's log is read before the next try.
                outbox.setStatus(.waiting, of: message.id, in: contactID)
            }
            return false
        }
    }
}
