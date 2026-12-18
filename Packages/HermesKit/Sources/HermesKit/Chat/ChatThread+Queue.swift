import Foundation

/// A message waiting for the running reply to end, when it goes to the agent as a turn of its own.
public struct QueuedMessage: Identifiable, Equatable, Sendable, Codable {
    /// The ID it was submitted under, which the gateway lists it by (`input_id`).
    public let id: String
    /// What you typed, without its files.
    public let text: String
    /// On this device only, and not sent until you say so: Stop took it back from the gateway, or
    /// the gateway couldn't be given it.
    public var isHeld = false
    /// The gateway's own name for it, once the gateway has it.
    var admissionID: String?
    /// Optional, so held messages cached before it was added still load.
    private var widget: Bool?
    /// Files already on the gateway that go with it. Optional for older caches.
    private var uploaded: [AttachmentRef]?
    /// The files as you picked them, so Edit can put them back in the box. In memory only: they
    /// can be large, and the gateway already has them.
    var originals: [Attachment] = []
    /// Written while the chat couldn't reach the gateway, and not on it yet (`ChatThread+Outbox.swift`).
    /// `nil` for the rest. Optional, so caches from before it still load.
    public internal(set) var outbox: OutboxState?
    /// Why the gateway didn't take it, when `outbox` is `.failed`.
    public internal(set) var failure: String?

    private enum CodingKeys: String, CodingKey {
        case id, text, isHeld, admissionID, widget, uploaded, outbox, failure
    }

    /// A widget's prompt (`ChatThread+Widgets.swift`): sent hidden, shown as "From a widget", and
    /// only removable. Never held: it's dropped instead.
    public var isFromWidget: Bool { widget == true }

    public var files: [AttachmentRef] { uploaded ?? [] }

    /// Edit puts the files back in the box, so it needs them; after a relaunch only Remove and
    /// Send Now are left for a message with files.
    public var canEdit: Bool { !isFromWidget && (files.isEmpty || !originals.isEmpty) }

    init(
        id: String, text: String, isHeld: Bool = false, admissionID: String? = nil, isFromWidget: Bool = false,
        files: [AttachmentRef] = [], originals: [Attachment] = [], outbox: OutboxState? = nil, failure: String? = nil
    ) {
        self.id = id
        self.text = text
        self.isHeld = isHeld
        self.admissionID = admissionID
        widget = isFromWidget ? true : nil
        uploaded = files.isEmpty ? nil : files
        self.originals = originals
        self.outbox = outbox
        self.failure = failure
    }

    /// On its way to the gateway: there's nothing to take back yet.
    public var isSending: Bool { !isHeld && admissionID == nil }

    /// How it shows once sent: the text, then a line for each file, as a message sent between
    /// turns shows.
    var shown: String {
        ([text] + [files.map(\.line).joined(separator: "\n")]).filter { !$0.isEmpty }.joined(separator: "\n\n")
    }

    /// What `prompt.submit` takes: images by path in `attachments`, always given so the message
    /// doesn't take images staged for another, and files named in the text.
    var submitParams: [String: JSONValue] {
        [
            "text": .string(ChatThread.message(text, with: files)),
            "attachments": .array(files.filter { $0.kind == .image }.map(\.submitted)),
        ]
    }
}

/// The queue is the gateway's own (Hermes keeps one per chat and the official app shows the same
/// one), so a queued message goes out even with this app closed. Everything you can do to a queued
/// message starts by taking it back with `prompt.cancel`; see `docs/agents/canonical-protocol.md`.
extension ChatThread {
    /// A message can wait for the running reply to end. Only the gateway's own listener keeps a
    /// queue that can be listed and taken back; the dashboard's can't, so there's no queue there.
    public var canQueue: Bool { canSend && state.isRunning && (queuesOnGateway || isDemo) }

    /// Whether any queued message is held on this device.
    public var holdsQueue: Bool { queue.contains(where: \.isHeld) }

    /// Your Stop holds what waits on the gateway (Hermes 1.0). Resume sends it, and so does your
    /// next message, which goes after it.
    public var queueHeldByStop: Bool { gatewayHoldsQueue && queuedOnGateway.contains { !$0.isHeld } }

    /// Whether `item` is one the gateway holds for your Stop.
    public func isHeldByStop(_ item: QueuedMessage) -> Bool {
        !item.isHeld && item.outbox == nil && queueHeldByStop
    }

    var isDemo: Bool {
        #if DEBUG
            playsDemoReplies && channel() == nil
        #else
            false
        #endif
    }

    // MARK: - Your actions

    /// Queues `text` behind the running reply. With nothing running, or for a command, it's sent
    /// as usual: commands run when you send them.
    public func enqueue(_ text: String) {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard canQueue, !text.isEmpty, !text.hasPrefix("/") else { return send(text) }
        noteSent()
        // Behind what was written offline, which joins the same queue once it goes.
        if holdForLater(text) { return }
        enqueue(QueuedMessage(id: UUID().uuidString, text: text))
    }

    /// Queues a message whose files are already on the gateway (`send(_:attachments:)`). Its text
    /// isn't read for commands: one sent between turns with files isn't either.
    func enqueue(_ text: String, files: [AttachmentRef], originals: [Attachment]) {
        enqueue(QueuedMessage(id: UUID().uuidString, text: text, files: files, originals: originals))
    }

    private func enqueue(_ item: QueuedMessage) {
        var item = item
        if isDemo { item.admissionID = "demo" }
        queue.append(item)
        if !isDemo { Task { await admit(item) } }
    }

    /// Whether Send Now can take `item` at the moment: files can't join a running reply, which
    /// takes only text.
    public func canSendNow(_ item: QueuedMessage) -> Bool {
        // Sent on its own, it would go after the rest of what the gateway holds: Resume sends all.
        canSend && !item.isFromWidget && (item.files.isEmpty || !state.isRunning) && !isHeldByStop(item)
    }

    /// Sends a queued message at once: into the running reply as a steer, or as the next message
    /// when nothing runs.
    public func sendNow(_ item: QueuedMessage) {
        guard canSendNow(item), queue.contains(item) else { return }
        Task {
            guard await takeBack(item) else { return }
            guard !item.files.isEmpty, !isDemo else { return send(isDemo ? item.shown : item.text) }
            guard let sessionID, let channel = channel() else { return }
            noteSent()
            state.sendLocally(item.shown)
            await submit(item.text, sessionID: sessionID, channel: channel, extra: item.submitParams)
        }
    }

    /// Takes a queued message out of the queue and puts its text and files in the message box.
    public func edit(_ item: QueuedMessage) {
        guard queue.contains(item), item.canEdit else { return }
        Task {
            guard await takeBack(item) else { return }
            if !item.text.isEmpty { prefill = item.text }
            returnedAttachments += item.originals
        }
    }

    public func remove(_ item: QueuedMessage) {
        guard queue.contains(item) else { return }
        Task { _ = await takeBack(item) }
    }

    /// Sends the held messages, in order: the gateway's with `prompt.resume_queue`, and the ones
    /// held here queued again behind them. With nothing running the first starts at once.
    public func resumeQueue() {
        guard canSend else { return }
        if queueHeldByStop { releaseGatewayHold() }
        let held = queue.filter(\.isHeld)
        for item in held {
            guard let index = queue.firstIndex(of: item) else { continue }
            queue[index].isHeld = false
        }
        #if DEBUG
            if isDemo {
                for index in queue.indices where queue[index].outbox == nil { queue[index].admissionID = "demo" }
                if !state.isRunning { startNextDemoQueued() }
                return
            }
        #endif
        // One at a time, so the gateway queues them in this order.
        Task { for item in held { await admit(item) } }
    }

    /// A message you send while the gateway holds the queue: it lets the held ones go, and they go
    /// first, so it waits behind them in the queue instead of showing as sent.
    func sendBehindHeld(_ text: String) {
        noteSent()
        gatewayHoldsQueue = false
        enqueue(QueuedMessage(id: UUID().uuidString, text: text))
        #if DEBUG
            if isDemo { startNextDemoQueued() }
        #endif
    }

    /// Lets go of what the gateway holds for your Stop. Shown as sent at once; on a refusal the
    /// gateway's lists still say it's held.
    private func releaseGatewayHold() {
        gatewayHoldsQueue = false
        #if DEBUG
            if isDemo { return startNextDemoQueued() }
        #endif
        guard let sessionID = liveSessionID, let channel = channel() else { return }
        Task {
            do {
                _ = try await channel.call("prompt.resume_queue", params: ["session_id": .string(sessionID)])
            } catch {
                gatewayHoldsQueue = true
                state.addNotice(
                    String(localized: "Couldn't send the queued messages: \(AppModel.describe(error))"))
            }
        }
    }

    /// Before a Stop the gateway holds: a widget's prompt isn't kept, since sent after you resume it
    /// would answer a click from long before.
    func dropQueuedWidgetPrompts() async {
        for item in queue where item.isFromWidget && !item.isSending {
            _ = await takeBack(item, quiet: true)
        }
    }

    // MARK: - The gateway's queue

    /// Gives a queued message to the gateway, which sends it when the turns before it end. A
    /// failure holds it here under the same ID: the gateway answers a second try of an ID it did
    /// take with the first one's receipt, so trying again can't send the message twice. A widget's
    /// prompt isn't held but dropped, and the failure returned for the widget to hear.
    @discardableResult
    func admit(_ item: QueuedMessage) async -> (any Error)? {
        do {
            guard let sessionID = liveSessionID, let channel = channel() else { throw GatewayError.disconnected }
            var params = item.submitParams
            params["session_id"] = .string(sessionID)
            params["submission_id"] = .string(item.id)
            if item.isFromWidget { params["display_kind"] = .string(GatewayTurn.hiddenKind) }
            let receipt = try await channel.call("prompt.submit", params: .object(params))
            guard let index = queue.firstIndex(where: { $0.id == item.id }) else { return nil }
            switch receipt["status"]?.stringValue {
            case "started": began(item.id)
            // An earlier try that didn't hear back had gone out after all.
            case "terminal": queue.remove(at: index)
            default:
                queue[index].admissionID = receipt["admission_id"]?.stringValue
                // Written offline, it's in the gateway's queue now, behind the reply.
                queue[index].outbox = nil
            }
            return nil
        } catch {
            let index = queue.firstIndex(where: { $0.id == item.id })
            if item.isFromWidget {
                if let index { queue.remove(at: index) }
                return error
            }
            guard let index else { return error }
            if item.outbox != nil {
                notSent(at: index, error)
                return error
            }
            queue[index].isHeld = true
            queue[index].admissionID = nil
            state.addNotice(
                String(localized: "Couldn't queue it on the gateway, so it waits here: \(AppModel.describe(error))"))
            return error
        }
    }

    /// Takes a message out of the queue: off the gateway with `prompt.cancel`, or off this device
    /// when it's held. `false` when it's still there or had already started. The gateway stops a
    /// started one in the same call, so the message then shows as sent, with a notice unless `quiet`.
    private func takeBack(_ item: QueuedMessage, quiet: Bool = false) async -> Bool {
        guard let index = queue.firstIndex(where: { $0.id == item.id }) else { return false }
        guard !item.isHeld, !isDemo else {
            queue.remove(at: index)
            return true
        }
        guard let admission = item.admissionID, let sessionID = liveSessionID, let channel = channel() else {
            return false
        }
        // The gateway's lists leave it out from here on, so it doesn't come back while this runs.
        takenBack.insert(item.id)
        queue.remove(at: index)
        do {
            let receipt = try await channel.call(
                "prompt.cancel", params: ["session_id": .string(sessionID), "admission_id": .string(admission)])
            if receipt["status"] == "terminal", receipt["outcome"] == "cancelled" { return true }
            show(started: item)
            if !quiet {
                state.addNotice(String(localized: "That message had already started, so its reply was stopped."))
            }
        } catch {
            takenBack.remove(item.id)
            queue.insert(item, at: min(index, queue.count))
            state.addNotice(String(localized: "Couldn't take your queued message back: \(AppModel.describe(error))"))
        }
        return false
    }

    /// Before Stop: the gateway would start the next queued message the moment the reply stops,
    /// so they come back first and are held here until you resume them.
    func holdQueue() async {
        for item in queue where !item.isHeld && !item.isSending {
            if isDemo {
                if let index = queue.firstIndex(of: item) { queue[index].isHeld = true }
            } else if await takeBack(item, quiet: true), !item.isFromWidget {
                // A new ID: the gateway knows the old one as cancelled. A widget's prompt isn't
                // kept: sent after you resume, it would answer a click from long before.
                queue.append(
                    QueuedMessage(
                        id: UUID().uuidString, text: item.text, isHeld: true, files: item.files,
                        originals: item.originals))
            }
        }
    }

    /// Reads the gateway's list of what's waiting and running (`pending`, in an attach's snapshot
    /// and every `session.info` about the queue). `attaching`: the snapshot already shows the
    /// running turn's message.
    func adoptQueue(from info: JSONValue?, attaching: Bool = false) {
        guard case .array(let rows) = info?["pending"] else { return }
        // Only a gateway that can hold its queue on Stop says whether it does.
        if let held = info?["queue_held"]?.boolValue {
            ownerHoldsQueue = true
            gatewayHoldsQueue = held
        }
        let running = info?["running"]?.boolValue ?? state.isRunning
        var waiting: [QueuedMessage] = []
        var lost: [LostTurn] = []
        for row in rows {
            // Lost in a restart, whoever sent it: it holds up everything behind it.
            if row["status"]?.stringValue == "unknown" {
                if let turn = LostTurn(row) { lost.append(turn) }
                continue
            }
            // A message being steered into the reply is listed as started; it isn't a turn.
            guard let id = row["input_id"]?.stringValue, let text = row["text"]?.stringValue,
                !sentDirectly.contains(id), !takenBack.contains(id), row["steering"]?.boolValue != true
            else { continue }
            let mine = queue.contains { $0.id == id }
            switch row["status"]?.stringValue {
            case "queued":
                // Another app's: only what the gateway offers queue controls for (typed messages,
                // not a routine's result), and only behind a reply. Anything sent to an idle chat
                // is listed as queued for a moment before it starts.
                guard mine || (running && !CanonicalProtocol.rows(row["controls"]).isEmpty) else { continue }
                // Yours keeps what only this device knows: the text without file lines, the files.
                var item = queue.first { $0.id == id } ?? QueuedMessage(id: id, text: text)
                item.isHeld = false
                item.outbox = nil
                item.failure = nil
                item.admissionID = row["admission_id"]?.stringValue
                waiting.append(item)
            case "started" where mine:
                if attaching { queue.removeAll { $0.id == id } } else { began(id) }
            default:
                break
            }
        }
        lostTurns = lost.filter { !discarding.contains($0.id) }
        // Held ones first: they're older. One not listed any more has gone out or been taken back,
        // unless the gateway hasn't answered for it yet.
        let listed = Set(waiting.map(\.id))
        queue =
            queue.filter { $0.isHeld && !listed.contains($0.id) } + waiting
            + queue.filter { $0.isSending && !listed.contains($0.id) }
    }

    /// A queued message's turn began: it leaves the queue and shows as sent.
    private func began(_ id: String) {
        guard let index = queue.firstIndex(where: { $0.id == id }) else { return }
        show(started: queue.remove(at: index))
    }

    private func show(started item: QueuedMessage) {
        if item.isFromWidget {
            // Nothing to show: the widget changing is the answer.
            widgetTurnRunning = true
            if !state.isRunning { state.beginTurn() }
            return
        }
        let text = item.shown
        if let start = elsewhereTurnStart {
            // `message.start` came first and marked where the turn begins.
            elsewhereTurnStart = nil
            state.insertPrompt(HistoryMessage(role: "user", text: text), at: start)
        } else if state.isRunning {
            state.steerLocally(text)
        } else {
            state.sendLocally(text)
        }
    }

    #if DEBUG
        /// The demo has no gateway to send the next queued message when a reply ends.
        func startNextDemoQueued() {
            guard isDemo, !state.isRunning, let index = queue.firstIndex(where: { !$0.isHeld && $0.outbox == nil })
            else { return }
            let item = queue.remove(at: index)
            if item.isFromWidget {
                playDemoWidgetTurn(item.text)
            } else {
                state.sendLocally(item.shown)
                playDemoReply()
            }
        }
    #endif
}
