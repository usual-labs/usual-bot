import CryptoKit
import Foundation
import Observation
import os

/// One room: its transcript, who is answering, the approvals its agents wait on, and sending.
///
/// `sync()` reads the log after the last event it has, then the room's status. A gateway that
/// says a room moved (`groups.changed`, Hermes 0.23.3) has the app call it then, and the room view
/// polls only as a backstop (`pollInterval`); an older one is polled every 2 s while the room is on
/// screen, and when the room list shows new events.
@MainActor
@Observable
public final class RoomThread {
    public enum Phase: Equatable {
        case loading
        case ready
        case failed(String)
    }

    public let roomID: String
    public private(set) var name: String
    public internal(set) var state: RoomState
    public private(set) var phase: Phase = .loading
    /// Members answering right now, when the gateway names them (Hermes 0.22.4 and later).
    public private(set) var working: Set<String> = []
    /// When each member answering began, where the gateway says (`member_activity.started_at`).
    public private(set) var workingSince: [String: Date] = [:]
    /// Whether any agent is answering; older gateways report only this, not who.
    public private(set) var isBusy = false
    /// Commands the room's agents wait on, with who asked.
    public private(set) var approvals: [RoomApproval] = []
    /// Turns that stopped partway, by task ID. Most can be run again; see `unretryable`.
    public private(set) var retries: [String] = []
    /// Retries Hermes can only dismiss: it can't tell whether the turn finished (canonical protocol).
    public private(set) var unretryable: Set<String> = []
    /// Whose turn each retry is, where that could be told (`retryMember`).
    private var retryMembers: [String: String] = [:]
    /// What the gateway reported with each retry, which retrying or dismissing it must name.
    private var retryTasks: [String: (member: String, generation: Int)] = [:]
    /// The gateway takes `groups.discard`, which drops one turn; the legacy one only stops them all.
    private var discards = false
    /// The room's purpose, notes and who answers; `nil` where the gateway's Hermes has none (before 0.23).
    public internal(set) var settings: RoomSettings?
    /// The ways of choosing who answers that the gateway takes; empty where it has none.
    public internal(set) var routingModes: [RoomRouting] = []
    /// How many times one discussion can carry on past its cap; `nil` where the gateway can't.
    var maxContinues: Int?
    /// Pauses you answered here: carried on, or left alone until the app next starts.
    var answeredPauses: Set<String> = []
    /// Members with a turn running or queued at the last read.
    private var lastLive: Set<String> = []
    /// Your messages sent but not yet back in the log.
    public internal(set) var pending: [PendingMessage] = []
    /// A message that didn't send, for the message box to take back so its text isn't lost.
    public var unsent: String?
    /// Member replies since you last had the room on screen.
    public private(set) var unreadCount = 0
    /// Whether the gateway's room service is running; rooms can't be used without it.
    public private(set) var driverRunning = true
    #if DEBUG
        /// The demo: approvals answer with no gateway to tell.
        var answersLocally = false
    #endif
    /// The room calls the gateway takes (`groups.capabilities`'s `methods`); empty where it
    /// didn't say, which offers none of the calls that need it.
    public internal(set) var methods: Set<String> = []
    /// The Bots the gateway would seat (`groups.capabilities`'s `seatable_profiles`); `nil` where
    /// it didn't say, which offers every Bot.
    public internal(set) var seatable: Set<String>?
    /// The gateway says when this room moves (`groups.state`'s `change_events`), so polling is
    /// only a backstop.
    public private(set) var pushesChanges = false
    /// The room's revision at the last read, which a change of members must name.
    @ObservationIgnored var revision: Int?
    /// The members as `groups.state` sent them, to send back unchanged in a change of members:
    /// a member on another gateway has a target this app can't make.
    @ObservationIgnored var rosterRows: [JSONValue] = []
    /// Files read from the gateway this run, by attachment ID.
    @ObservationIgnored var downloaded: [String: Data] = [:]
    /// Each file's upload ID while its message hasn't gone, by the box's attachment: sending again
    /// reuses it, so the gateway files a retry over the first try instead of keeping both against
    /// the room's quota for unattached uploads.
    @ObservationIgnored var uploadIDs: [Attachment.ID: String] = [:]
    /// A demo room: changes apply here, with no gateway.
    var isSample = false
    /// A change arrived while a sync ran: read again when it ends.
    @ObservationIgnored private var syncAgain = false

    var isVisible = false {
        didSet {
            guard isVisible else {
                if oldValue { newLines.wentOffScreen() }
                return
            }
            if !oldValue { newLines.cameOnScreen(unread: unreadCount, since: lastViewed) }
            markViewed()
        }
    }
    private var newLines = NewLineKeeper()
    /// Where the NEW line goes (`NewLineKeeper`).
    public var newLine: NewLine? { newLines.line }

    /// Another chat or room took this one's place, or its window closed (`NewLineKeeper.left`).
    /// Still on screen in a window of its own, the line stays (`ChatThread.left`).
    public func left() {
        guard !isVisible else { return }
        newLines.left()
    }

    /// The room was opened: a NEW line from an earlier visit goes, and unread messages, if it isn't
    /// on screen yet, place one.
    public func opened() { newLines.opened(unread: unreadCount, since: lastViewed) }
    /// Where opening the room goes now, whichever comes first: the view opening it or the room
    /// counting as looked at (`NewLineKeeper.opening`).
    public var openingLine: NewLine? { newLines.opening(unread: unreadCount, since: lastViewed) }
    /// Set by the app: a reply or a request you aren't looking at.
    var alert: ((AgentAlert) -> Void)?
    /// Set by the app: a request alerted about is over, by its alert's ID.
    var alertWithdrawn: ((String) -> Void)?
    /// Set by the app: you sent a message here (the share sheet's order and suggestions).
    var messageSent: (() -> Void)?
    /// How many messages you've sent here, counted once each by `noteSent()` whichever way they
    /// went. The iPhone taps for each (`ConversationHaptics`).
    public private(set) var sends = 0

    /// You sent a message here.
    func noteSent() {
        sends += 1
        messageSent?()
    }

    private var lastViewed: Date?
    private var syncing = false
    private var announcedRequests: Set<String> = []
    let channel: @MainActor () -> JSONRPCChannel?

    private static let log = Logger(subsystem: "UsualBot", category: "rooms")

    init(summary: RoomSummary, channel: @escaping @MainActor () -> JSONRPCChannel?) {
        roomID = summary.id
        name = summary.name
        state = RoomState(members: summary.members)
        self.channel = channel
    }

    public struct PendingMessage: Identifiable, Equatable, Sendable {
        public let id: String
        public let text: String
        /// The log event ID the gateway gives it: `user:` + SHA-256 of the client's event ID.
        let eventID: String
        /// The names of files going with it.
        public var files: [String] = []
    }

    func addNotice(_ text: String) { state.addNotice(text) }

    /// The last event applied; the roster compares it with the room's newest.
    var cursor: Int { state.cursor }

    public var activity: Contact.Activity {
        if !approvals.isEmpty || !retries.isEmpty { return .needsYou }
        return isBusy || !pending.isEmpty ? .working : .idle
    }

    /// The newest message, for the sidebar.
    public var preview: String? {
        for item in state.items.reversed() {
            switch item.content {
            case .user(let text): return Self.readable(text)
            case .member(let id, let text): return "\(state.name(id)): \(Self.readable(text))"
            default: continue
            }
        }
        return nil
    }

    /// A message as one plain line, without its `MEDIA:`, widget and attachment lines.
    nonisolated static func readable(_ text: String) -> String {
        if let plain = MessageSearch.plain(text).nonBlank { return plain }
        let widget = text.split(whereSeparator: \.isNewline).contains { WidgetDirective.parse($0) != nil }
        return widget ? WidgetDirective.sentWords : String(localized: "Sent a file")
    }

    func update(_ summary: RoomSummary) {
        name = summary.name
    }

    func adoptName(_ name: String) {
        self.name = name
    }

    /// Names members as the sidebar names their Bots, by profile.
    func useNames(_ names: [String: String]) {
        // Only on a change: a mutating call notifies even when it changes nothing (see `sync`).
        if names != state.agentNames { state.useNames(names) }
    }

    // MARK: - Reading

    /// Reads new events and the room's status. Safe to call often: a call while one runs makes that
    /// one read once more as it ends, so a change told meanwhile isn't missed.
    public func sync() async {
        guard let channel = channel() else { return }
        // A change told while reading may have missed this read: read once more after it.
        guard !syncing else {
            syncAgain = true
            return
        }
        syncing = true
        defer { syncing = false }
        repeat {
            syncAgain = false
            await read(on: channel)
        } while syncAgain
    }

    /// How long the room view waits between reads while the room is on screen.
    public var pollInterval: Duration { pushesChanges ? .seconds(30) : .seconds(2) }

    private func read(on channel: JSONRPCChannel) async {
        do {
            var hasMore = true
            var newReplies = 0
            while hasMore {
                let page = try await channel.call(
                    "groups.log",
                    params: ["room_id": .string(roomID), "since_seq": .number(Double(cursor)), "limit": 200])
                var events: [RoomEvent] = []
                if case .array(let raw) = page["events"] { events = raw.compactMap(RoomEvent.init) }
                newReplies += events.filter { $0.kind == "message.member" && isNew($0) }.count
                // A mutating call on an @Observable property notifies even when it changes nothing
                // (only a plain set compares), so an empty sync redrew the open room every 2 s.
                if !events.isEmpty { state.apply(events) }
                hasMore = page["has_more"]?.boolValue == true && !events.isEmpty
            }
            if pending.contains(where: { state.seenEventIDs.contains($0.eventID) }) {
                pending.removeAll { state.seenEventIDs.contains($0.eventID) }
            }
            if phase == .ready, !isVisible, newReplies > 0 {
                unreadCount += newReplies
                announceNewestReply()
            }
            // The first load sets the baseline: replies from before this device saw the room aren't new.
            if isVisible || lastViewed == nil { markViewed() }
            try await readStatus(on: channel)
            announceRequests()
            phase = .ready
        } catch {
            if phase != .ready { phase = .failed(AppModel.describe(error)) }
            Self.log.error("Room sync failed: \(AppModel.describe(error), privacy: .public)")
        }
    }

    /// A reply counts as unread when it arrived after you last looked; the first load of a room
    /// this device never showed counts nothing.
    private func isNew(_ event: RoomEvent) -> Bool {
        guard let lastViewed else { return false }
        return event.createdAt > lastViewed
    }

    private func announceNewestReply() {
        for item in state.items.reversed() {
            guard case .member(let id, let text) = item.content else { continue }
            let sender = state.anyMember(id)?.profile ?? id
            alert?(
                AgentAlert(
                    id: UUID().uuidString, kind: .message, subtitle: state.name(id), preview: AgentAlert.banner(text),
                    sender: sender))
            return
        }
    }

    /// Alerts about what's newly waiting on you, and takes back what no longer is.
    private func announceRequests() {
        let waiting =
            approvals.map { approval in
                (
                    id: approval.id,
                    text: approval.prompt.waitingAsk(by: state.name(approval.memberID), advanced: AppView.isAdvanced)
                )
            }
            + retries.map { taskID in
                (
                    id: taskID,
                    text: unretryable.contains(taskID)
                        ? String(localized: "A reply may not have finished. Open the room to dismiss it.")
                        : retryMember(taskID).map {
                            String(localized: "\(state.name($0))'s reply stopped partway. Open the room to try again.")
                        } ?? String(localized: "A reply stopped partway. Open the room to try again.")
                )
            }
        for request in waiting where !announcedRequests.contains(request.id) && !isVisible {
            alert?(AgentAlert(id: request.id, kind: .needsYou, subtitle: nil, preview: request.text))
        }
        let ids = Set(waiting.map(\.id))
        for id in announcedRequests.subtracting(ids) { alertWithdrawn?(id) }
        announcedRequests = ids
    }

    private func readStatus(on channel: JSONRPCChannel) async throws {
        discards = await channel.dialect == .canonical
        let result = try await channel.call("groups.state", params: ["room_id": .string(roomID)])
        if let room = result["room"], case .array(let raw) = room["members"] {
            let members = raw.compactMap(RoomMember.init)
            if !members.isEmpty, members != state.members { state.replaceMembers(members) }
            if raw != rosterRows { rosterRows = raw }
        }
        revision = result["room"]?["revision"]?.intValue
        let pushes = result["change_events"]?.boolValue == true
        if pushes != pushesChanges { pushesChanges = pushes }
        readSettings(result)
        // The gateway leaves the status out when its room service isn't running.
        guard let status = result["driver_status"] else {
            driverRunning = false
            working = []
            if !workingSince.isEmpty { workingSince = [:] }
            isBusy = false
            approvals = []
            retries = []
            unretryable = []
            retryMembers = [:]
            retryTasks = [:]
            lastLive = []
            return
        }
        driverRunning = status["running"]?.boolValue ?? true
        // Queued turns wait behind another; only running ones are replying.
        var live: Set<String> = []
        if case .array(let activity) = status["member_activity"] {
            working = Set(
                activity.filter { $0["status"]?.stringValue != "queued" }.compactMap { $0["member_id"]?.stringValue })
            live = Set(activity.compactMap { $0["member_id"]?.stringValue })
            let since = Self.startTimes(activity)
            if since != workingSince { workingSince = since }
        } else {
            working = []
            if !workingSince.isEmpty { workingSince = [:] }
        }
        isBusy = !working.isEmpty || status["working"]?.boolValue == true
        let earlier = Set(retries)
        if case .array(let actions) = status["pending_actions"] {
            approvals = actions.compactMap(RoomApproval.init)
            let retryActions = actions.filter { ["retry", "discard"].contains($0["kind"]?.stringValue) }
            retries = retryActions.compactMap { $0["task_id"]?.stringValue }
            unretryable = Set(
                retryActions.filter { $0["kind"]?.stringValue == "discard" }.compactMap { $0["task_id"]?.stringValue })
            retryTasks = [:]
            for action in retryActions {
                guard let task = action["task_id"]?.stringValue, let member = action["member_id"]?.stringValue,
                    let generation = action["execution_generation"]?.intValue
                else { continue }
                retryTasks[task] = (member, generation)
            }
        } else {
            approvals = []
            retries = []
            unretryable = []
            retryTasks = [:]
        }
        noteWhoseRetries(new: retries.filter { !earlier.contains($0) }, stopped: lastLive.subtracting(live))
        lastLive = live
    }

    /// A retry names only its task. One that appears just as one member stops answering is that
    /// member's; with more at once, there's no telling which is whose.
    private func noteWhoseRetries(new: [String], stopped: Set<String>) {
        retryMembers = retryMembers.filter { retries.contains($0.key) }
        if new.count == 1, stopped.count == 1, let member = stopped.first { retryMembers[new[0]] = member }
    }

    /// The member whose turn `taskID` is, when it could be told.
    public func retryMember(_ taskID: String) -> String? { retryMembers[taskID] }

    /// Why `taskID`'s turn failed, in words, and whether trying again can help; `nil` when the
    /// room's log didn't say.
    public func retryReason(_ taskID: String) -> (text: String, helps: Bool)? {
        guard let member = retryMembers[taskID] ?? retryTasks[taskID]?.member, let code = state.failures[member],
            let text = TurnFailure.roomReason(code)
        else { return nil }
        return (text, TurnFailure.roomRetryHelps(code))
    }

    /// Dismissing `taskID` also stops every other turn running or waiting in the room.
    public func dismissStopsOthers(_ taskID: String) -> Bool { !(discards && retryTasks[taskID] != nil) }

    // MARK: - Your actions

    public var canSend: Bool { phase == .ready && driverRunning && (channel() != nil || isSample) }

    /// Sends a message to the room. Without @mentions every member answers; with them, only
    /// those named.
    public func send(_ text: String) {
        _ = startSending(text)
    }

    /// Sends a message to the room, and answers whether the gateway took it: a notification's
    /// Reply waits on it.
    func post(_ text: String) async -> Bool {
        await startSending(text)?.value ?? false
    }

    /// Shows the message as sending at once, and sends it. One the gateway didn't take goes back
    /// into the message box, and the room says why.
    private func startSending(_ text: String) -> Task<Bool, Never>? {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if isSample, !text.isEmpty {
            noteSent()
            postSample(text, files: [])
            return Task { true }
        }
        guard canSend, !text.isEmpty, let channel = channel() else { return nil }
        let clientID = UUID().uuidString.lowercased()
        let message = PendingMessage(id: clientID, text: text, eventID: Self.userEventID(clientID))
        pending.append(message)
        noteSent()
        return Task {
            do {
                _ = try await channel.call(
                    "groups.send",
                    params: [
                        "room_id": .string(roomID), "event_id": .string(clientID),
                        "payload": ["text": .string(text), "thread_id": .string(clientID)],
                    ])
                await sync()
                return true
            } catch {
                pending.removeAll { $0.id == clientID }
                unsent = text
                let reason = AppModel.describe(error)
                state.addNotice(
                    String(localized: "Didn't send. It's back in the message box: \(reason)"))
                return false
            }
        }
    }

    /// Asks every agent in the room to stop.
    public func stop() {
        guard let channel = channel() else { return }
        Task {
            do {
                _ = try await channel.call(
                    "groups.stop",
                    params: ["room_id": .string(roomID), "cancel_id": .string("usualbot-\(UUID().uuidString)")])
                await sync()
            } catch {
                state.addNotice(AppModel.describe(error))
            }
        }
    }

    /// Answers an agent's approval request. Rooms offer only "once" and "deny".
    public func answer(_ approval: RoomApproval, with choice: ApprovalPrompt.Choice) {
        let channel = channel()
        #if DEBUG
            guard channel != nil || answersLocally else { return }
        #else
            guard channel != nil else { return }
        #endif
        approvals.removeAll { $0.id == approval.id }
        state.addAnswered(
            AnsweredApproval(
                command: approval.prompt.shortCommand, choice: choice, asker: state.name(approval.memberID),
                subject: .init(approval.prompt.kind)))
        guard let channel else { return }
        Task {
            do {
                _ = try await channel.call(
                    "groups.approve",
                    params: [
                        "room_id": .string(roomID), "member_id": .string(approval.memberID),
                        "task_id": .string(approval.taskID),
                        "execution_generation": .number(Double(approval.executionGeneration)),
                        "choice": .string(choice.rawValue), "request_id": .string(approval.prompt.id),
                    ])
            } catch {
                state.addNotice(AppModel.describe(error))
            }
            await sync()
        }
    }

    /// Runs a turn that stopped partway again.
    public func retry(_ taskID: String) {
        retries.removeAll { $0 == taskID }
        guard let channel = channel() else { return }
        let params = taskParams(taskID)
        Task {
            do {
                _ = try await channel.call("groups.retry", params: params)
            } catch {
                state.addNotice(String(localized: "Couldn't try again: \(AppModel.describe(error))"))
            }
            await sync()
        }
    }

    /// The room, task and, where the gateway reported them, the member and turn a retry names.
    /// The canonical protocol requires them; the legacy one takes them too.
    private func taskParams(_ taskID: String) -> JSONValue {
        var params: [String: JSONValue] = ["room_id": .string(roomID), "task_id": .string(taskID)]
        if let task = retryTasks[taskID] {
            params["member_id"] = .string(task.member)
            params["execution_generation"] = .number(Double(task.generation))
        }
        return .object(params)
    }

    /// Gives up on a turn that stopped partway. The dashboard socket has no `groups.discard`, so
    /// there this is `groups.stop`, which also stops any other turn running or waiting in the room.
    public func dismiss(_ taskID: String) {
        retries.removeAll { $0 == taskID }
        guard let channel = channel() else { return }
        let params = taskParams(taskID)
        let discardsOne = !dismissStopsOthers(taskID)
        Task {
            do {
                if discardsOne {
                    _ = try await channel.call("groups.discard", params: params)
                } else {
                    _ = try await channel.call(
                        "groups.stop",
                        params: ["room_id": .string(roomID), "cancel_id": .string("usualbot-\(UUID().uuidString)")])
                }
            } catch {
                state.addNotice(String(localized: "Couldn't dismiss: \(AppModel.describe(error))"))
            }
            await sync()
        }
    }

    func rename(to name: String, on channel: JSONRPCChannel) async throws {
        _ = try await channel.call(
            "groups.rename",
            params: [
                "room_id": .string(roomID), "event_id": .string(UUID().uuidString.lowercased()), "name": .string(name),
            ])
    }

    func disband(on channel: JSONRPCChannel) async throws {
        _ = try await channel.call(
            "groups.disband",
            params: ["room_id": .string(roomID), "cancel_id": .string("usualbot-\(UUID().uuidString)")])
    }

    /// Creates a room seating `profiles`, two to six agents on this gateway, and returns it as
    /// the room list would show it.
    static func create(named name: String, profiles: [String], on channel: JSONRPCChannel) async throws -> RoomSummary {
        // Seated as the official app seats them: you @mention each agent by its profile name.
        let members: [JSONValue] = profiles.map { profile in
            let profile = JSONValue.string(profile)
            return [
                "member_id": profile, "profile": profile, "handle": profile,
                "target": ["kind": "local", "profile": profile],
            ]
        }
        let result = try await channel.call(
            "groups.create",
            params: [
                "room_id": .string(UUID().uuidString.lowercased()),
                "name": .string(name.trimmingCharacters(in: .whitespacesAndNewlines)), "members": .array(members),
            ])
        guard let row = result["room"], let summary = RoomSummary(row) else { throw GatewayError.invalidResponse }
        return summary
    }

    /// Mark as Read, from the sidebar: a room's count is this device's own, so it stays here.
    func markRead() {
        markViewed()
    }

    private func markViewed() {
        lastViewed = Date()
        unreadCount = 0
    }

    /// The gateway files a user message under `user:` + SHA-256 of the client's event ID.
    nonisolated static func userEventID(_ clientID: String) -> String {
        let digest = SHA256.hash(data: Data(clientID.utf8))
        return "user:" + digest.map { String(format: "%02x", $0) }.joined()
    }

    #if DEBUG
        /// Tests and previews: a room already showing `events`.
        static func sample(
            _ summary: RoomSummary, events: [JSONValue], retries: [String: String?] = [:],
            settings: RoomSettings? = nil, maxContinues: Int? = nil, approvals: [JSONValue] = [],
            unread: Int = 0
        ) -> RoomThread {
            let room = RoomThread(summary: summary, channel: { nil })
            room.approvals = approvals.compactMap(RoomApproval.init)
            // The demo's approvals answer with no gateway to tell.
            room.answersLocally = !approvals.isEmpty
            room.settings = settings
            room.routingModes = settings == nil ? [] : RoomRouting.allCases
            room.maxContinues = maxContinues
            room.state.apply(events.compactMap(RoomEvent.init))
            room.retries = retries.keys.sorted()
            room.retryMembers = retries.compactMapValues { $0 }
            room.phase = .ready
            room.isSample = true
            room.unreadCount = unread
            room.methods = RoomThread.sampleMethods
            return room
        }

        /// Tests: replies that arrived while the room was out of sight. A sample room has no
        /// gateway, so `sync` cannot count them.
        func noteUnread(_ count: Int) { unreadCount += count }
    #endif
}

/// A room agent waiting for your OK on a command (`groups.state` → `pending_actions`).
public struct RoomApproval: Identifiable, Equatable, Sendable {
    public var id: String { prompt.id }
    public let memberID: String
    let taskID: String
    let executionGeneration: Int
    public let prompt: ApprovalPrompt

    init?(_ action: JSONValue) {
        guard action["kind"]?.stringValue == "approval",
            let memberID = action["member_id"]?.stringValue,
            let taskID = action["task_id"]?.stringValue,
            let generation = action["execution_generation"]?.intValue,
            let requestID = action["request_id"]?.stringValue ?? action["approval"]?["request_id"]?.stringValue
        else { return nil }
        self.memberID = memberID
        self.taskID = taskID
        executionGeneration = generation
        let approval = action["approval"] ?? .null
        // The room service only accepts "once" and "deny".
        var choices: [ApprovalPrompt.Choice] = []
        if case .array(let offered) = approval["choices"] {
            choices = offered.compactMap { $0.stringValue.flatMap(ApprovalPrompt.Choice.init(rawValue:)) }
                .filter { $0 == .once || $0 == .deny }
        }
        prompt = ApprovalPrompt(
            id: requestID, sessionID: action["session_id"]?.stringValue ?? "",
            command: approval["command"]?.stringValue ?? "", description: approval["description"]?.stringValue ?? "",
            choices: choices.isEmpty ? [.once, .deny] : choices)
    }
}
