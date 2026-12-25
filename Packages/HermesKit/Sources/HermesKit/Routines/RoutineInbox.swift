import Foundation
import Observation

/// A routine's result filed in its Bot's Inbox (`deliver: inbox`, Hermes 0.23.6 and later). The item
/// is the run's own session: Hermes copies nothing, and its read state is that session's, shared by
/// every app.
public struct InboxResult: Identifiable, Equatable, Sendable {
    /// The Bot's profile.
    public let profile: String
    /// The run's session: what opening and replying use.
    public let sessionID: String
    public let routineID: String
    public let routineName: String
    public let delivered: Date
    /// The start of its last reply, as Hermes keeps it.
    public let preview: String
    public internal(set) var unread: Bool
    /// Still running: Hermes keeps it read-only until it ends.
    public let running: Bool

    public var id: String { "\(profile)/\(sessionID)" }

    public init(
        profile: String, sessionID: String, routineID: String, routineName: String, delivered: Date,
        preview: String, unread: Bool, running: Bool = false
    ) {
        self.profile = profile
        self.sessionID = sessionID
        self.routineID = routineID
        self.routineName = routineName
        self.delivered = delivered
        self.preview = preview
        self.unread = unread
        self.running = running
    }

    /// One `inbox.list` item.
    init?(row: JSONValue, profile: String) {
        guard let session = row["session_id"]?.stringValue?.nonBlank,
            case .number(let seconds) = row["delivered_at"]
        else { return nil }
        self.init(
            profile: profile, sessionID: session, routineID: row["job_id"]?.stringValue ?? "",
            routineName: row["job_name"]?.stringValue?.nonBlank ?? String(localized: "Routine"),
            delivered: Date(timeIntervalSince1970: seconds), preview: row["preview"]?.stringValue ?? "",
            unread: row["unread"]?.boolValue ?? false, running: row["running"]?.boolValue ?? false)
    }

    /// The outcome in one line, for the list.
    public var line: String {
        if running { return String(localized: "Still running.") }
        let plain = AgentAlert.plain(preview)
        return plain.isEmpty ? String(localized: "Finished with nothing to say.") : plain
    }
}

/// Where the Inbox is read and marked: the gateway's `inbox.*` calls, or the demo.
@MainActor
protocol InboxBackend: AnyObject {
    /// The profile's results, newest first; `nil` when the gateway has no Inbox.
    func list(profile: String) async throws -> [InboxResult]?
    func mark(_ result: InboxResult, read: Bool) async throws
    /// The run's messages, read without attaching to it.
    func messages(of result: InboxResult) async throws -> [HistoryMessage]
    /// Attaches to the run's session, to reply in it.
    func attach(_ result: InboxResult) async throws -> BotChat.Opened
    /// Sends a reply in the attached session. The demo answers here; the gateway's answer arrives
    /// as events.
    func submit(_ text: String, sessionID: String) async throws -> String?
    func detach(sessionID: String) async
}

/// The gateway's Inbox calls on the app's socket.
@MainActor
final class GatewayInbox: InboxBackend {
    /// The most `inbox.list` reads: it counts unread results over the same window.
    static let limit = 200

    private let channel: @MainActor () -> JSONRPCChannel?
    private let auth: @MainActor () -> AuthSession?

    init(channel: @escaping @MainActor () -> JSONRPCChannel?, auth: @escaping @MainActor () -> AuthSession?) {
        self.channel = channel
        self.auth = auth
    }

    func list(profile: String) async throws -> [InboxResult]? {
        guard let channel = channel() else { throw GatewayError.disconnected }
        do {
            let page = try await channel.call(
                "inbox.list", params: ["profile": .string(profile), "limit": .number(Double(Self.limit))])
            guard case .array(let rows) = page["items"] else { throw GatewayError.invalidResponse }
            return rows.compactMap { InboxResult(row: $0, profile: profile) }
        } catch GatewayError.rpc(let code, _) where code == -32601 {
            return nil  // Older than the Inbox.
        }
    }

    func mark(_ result: InboxResult, read: Bool) async throws {
        guard let channel = channel() else { throw GatewayError.disconnected }
        let params: JSONValue = [
            "profile": .string(result.profile), "session_id": .string(result.sessionID), "read": .bool(read),
        ]
        _ = try await channel.call("inbox.read", params: params)
    }

    func messages(of result: InboxResult) async throws -> [HistoryMessage] {
        guard let auth = auth() else { throw GatewayError.disconnected }
        let page = try await auth.json(
            JSONValue.self,
            path:
                "/api/sessions/\(GatewayRoutines.escape(result.sessionID))/messages?profile=\(GatewayRoutines.escape(result.profile))&inline_images=false"
        )
        guard case .array(let rows) = page["messages"] else { throw GatewayError.invalidResponse }
        return rows.compactMap(HistoryMessage.init(storedRow:))
    }

    func attach(_ result: InboxResult) async throws -> BotChat.Opened {
        guard let channel = channel() else { throw GatewayError.disconnected }
        return try await BotChat.resume(profile: result.profile, sessionID: result.sessionID, on: channel)
    }

    func submit(_ text: String, sessionID: String) async throws -> String? {
        guard let channel = channel() else { throw GatewayError.disconnected }
        _ = try await channel.call(
            "prompt.submit", params: ["session_id": .string(sessionID), "text": .string(text)])
        return nil
    }

    func detach(sessionID: String) async {
        _ = try? await channel()?.call("session.close", params: ["session_id": .string(sessionID)])
    }
}

/// Every Bot's routine results filed in the Inbox, newest first, with how many are unread. Hidden
/// on a gateway without `inbox.list`.
@MainActor
@Observable
public final class RoutineInbox {
    public enum Phase: Equatable {
        case loading
        case ready
        case failed(String)
    }

    public private(set) var results: [InboxResult] = []
    public private(set) var phase: Phase = .loading
    /// Profiles whose gateway answered `inbox.list`: the Inbox shows, and the editor offers it.
    public private(set) var profiles: Set<String> = []
    /// The result open for reading and replying.
    public private(set) var chat: InboxChat?

    /// Whether any Bot has an Inbox.
    public var isAvailable: Bool { !profiles.isEmpty }
    public var unreadCount: Int { results.filter(\.unread).count }

    /// A result that finished unread since the first read, for a notification.
    @ObservationIgnored var announce: ((InboxResult) -> Void)?

    @ObservationIgnored let backend: any InboxBackend
    /// Results already seen finished. `nil` until the first read: nothing older is announced.
    @ObservationIgnored private var settled: Set<String>?
    /// Read states written here and not yet seen in a list, by result.
    @ObservationIgnored private var pending: [String: Bool] = [:]
    @ObservationIgnored private var reading: Task<Void, Never>?
    @ObservationIgnored private var again = false
    @ObservationIgnored private var generation = 0
    /// Profiles a read still has to list, including those asked for while one was under way.
    @ObservationIgnored private var queuedProfiles: [String] = []
    /// The queued read replaces every Bot's results. A full read and a partial one queued together
    /// become that one full read.
    @ObservationIgnored private var queuedFull = false
    /// A list is under way: a test waits for it to finish rather than for the first Bot's answer.
    var isReading: Bool { reading != nil }

    init(backend: any InboxBackend) {
        self.backend = backend
    }

    /// Reads `wanted`'s Inboxes, one at a time. A full read replaces every Bot's results, as a
    /// first load or a reconnect must: a Bot no longer listed leaves with them. A partial read
    /// keeps the Bots it didn't list. A read already under way lists these profiles once it finishes.
    func refresh(profiles wanted: [String], full: Bool) async {
        if full {
            queuedFull = true
            queuedProfiles = wanted
        } else if !queuedFull {
            for profile in wanted where !queuedProfiles.contains(profile) { queuedProfiles.append(profile) }
        }
        if let reading {
            again = true
            await reading.value
            return
        }
        let generation = generation
        let task = Task { [weak self] in
            guard let self else { return }
            repeat {
                again = false
                let batch = queuedProfiles
                let replacing = queuedFull
                queuedProfiles = []
                queuedFull = false
                await read(batch, full: replacing, generation: generation)
            } while again && self.generation == generation
        }
        reading = task
        await task.value
        if self.generation == generation { reading = nil }
    }

    private func read(_ wanted: [String], full: Bool, generation: Int) async {
        let listedNow = Set(wanted)
        var found = full ? [] : results.filter { !listedNow.contains($0.profile) }
        var answered = full ? [] : profiles.subtracting(listedNow)
        var failure: (any Error)?
        for profile in wanted {
            do {
                guard let listed = try await backend.list(profile: profile) else { continue }
                answered.insert(profile)
                found += listed
            } catch {
                failure = error
                // A failed read keeps what this profile showed.
                if profiles.contains(profile) {
                    answered.insert(profile)
                    found += results.filter { $0.profile == profile }
                }
            }
        }
        guard self.generation == generation else { return }
        if let failure, answered.isEmpty, phase != .ready {
            if failure as? GatewayError == .disconnected { return }
            phase = .failed(AppModel.describe(failure))
            return
        }
        adopt(found, profiles: answered)
    }

    func adopt(_ found: [InboxResult], profiles answered: Set<String>) {
        var listed = found.sorted { $0.delivered > $1.delivered }
        for index in listed.indices {
            guard let written = pending[listed[index].id] else { continue }
            if written == listed[index].unread { pending[listed[index].id] = nil }
            listed[index].unread = written
        }
        let finished = Set(listed.filter { !$0.running }.map(\.id))
        if let settled {
            for result in listed where result.unread && !result.running && !settled.contains(result.id) {
                announce?(result)
            }
        }
        settled = (settled ?? []).union(finished)
        if listed != results { results = listed }
        if answered != profiles { profiles = answered }
        if phase != .ready { phase = .ready }
    }

    /// Marks a result read or unread: at once here, and back if the gateway refuses.
    public func mark(_ result: InboxResult, read: Bool = true) {
        guard let index = results.firstIndex(where: { $0.id == result.id }), results[index].unread == read else {
            return
        }
        results[index].unread = !read
        pending[result.id] = !read
        let generation = generation
        Task {
            do {
                try await backend.mark(result, read: read)
            } catch {
                guard self.generation == generation else { return }
                pending[result.id] = nil
                if let index = results.firstIndex(where: { $0.id == result.id }) { results[index].unread = read }
            }
        }
    }

    /// Opens a result to read, marking it read; the one open before closes.
    public func open(_ result: InboxResult) -> InboxChat {
        if let chat, chat.result.id == result.id { return chat }
        close()
        let opened = InboxChat(result: result, backend: backend)
        chat = opened
        if result.unread { mark(result) }
        return opened
    }

    /// Lets go of the open result, and of its session if a reply attached to it.
    public func close() {
        chat?.close()
        chat = nil
    }

    /// A gateway event for the open result's session, while a reply runs there.
    func route(_ event: GatewayEvent) -> Bool {
        guard let chat, let session = chat.sessionID, event.sessionID == session else { return false }
        chat.apply(event)
        return true
    }

    /// The socket dropped: a reply's session has to attach again.
    func detach() { chat?.detached() }

    /// Forgets everything: signed out, or switched to another gateway.
    func clear() {
        generation += 1
        reading?.cancel()
        reading = nil
        queuedProfiles = []
        queuedFull = false
        close()
        settled = nil
        pending = [:]
        results = []
        profiles = []
        phase = .loading
    }
}
