import Foundation
import Observation

/// The messaging apps Hermes runs and the people asking to reach its Bots there, from the
/// dashboard's messaging and pairing routes. Neither route is told a profile, so both answer for
/// the gateway's own, the main Bot's. A gateway without the routes shows neither.
@MainActor
@Observable
public final class MessagingApps {
    public enum Phase: Equatable {
        case loading
        case ready
        /// This gateway's Hermes doesn't have the routes.
        case unsupported
        case failed(String)
    }

    /// The last Test of a platform: Hermes's own words for what it found.
    public enum Check: Equatable {
        case running
        case passed(String)
        /// Connected, but nobody can reach it yet.
        case warning(String)
        case failed(String)
    }

    public private(set) var phase: Phase = .loading
    /// Every platform Hermes knows, in its order.
    public private(set) var platforms: [MessagingPlatform] = []
    public private(set) var pairingPhase: Phase = .loading
    /// People waiting for your OK, without the ones you denied here.
    public private(set) var requests: [PairingRequest] = []
    /// People you let in.
    public private(set) var paired: [PairedUser] = []
    public internal(set) var checks: [MessagingPlatform.ID: Check] = [:]
    /// Requests and people being answered, by ID.
    public private(set) var busy: Set<String> = []
    /// The last action that didn't go through.
    public internal(set) var problem: String?
    /// Apps Hermes is starting without a restart after a save here. They show Connecting… until
    /// Hermes lists them up, or failed with its reason (`status(of:)`).
    public internal(set) var startingLive: Set<MessagingPlatform.ID> = []
    /// Apps Hermes can add from its plugin catalog (Hermes 1.0). Empty on an older Hermes.
    public internal(set) var catalog: [MessagingCatalogApp] = []
    /// The catalog app being added.
    public internal(set) var installing: MessagingCatalogApp.ID?

    let call: MessagingCall
    private let defaults: UserDefaults
    private let gatewayKey: @MainActor () -> String?
    private var pending: [PairingRequest] = []
    private var refreshing = false
    private var refreshAgain = false
    private var refreshingPairing = false

    init(call: @escaping MessagingCall, defaults: UserDefaults, gatewayKey: @escaping @MainActor () -> String?) {
        self.call = call
        self.defaults = defaults
        self.gatewayKey = gatewayKey
    }

    convenience init(
        auth: @escaping @MainActor () -> AuthSession?, defaults: UserDefaults,
        gatewayKey: @escaping @MainActor () -> String?
    ) {
        self.init(call: MessagingApps.live(auth), defaults: defaults, gatewayKey: gatewayKey)
    }

    /// Platforms set up on this gateway, on or off.
    public var setUp: [MessagingPlatform] { platforms.filter(\.isSetUp) }
    /// Platforms not set up yet.
    public var notSetUp: [MessagingPlatform] { platforms.filter { !$0.isSetUp } }

    public func platform(_ id: String) -> MessagingPlatform? { platforms.first { $0.id == id } }

    /// What the page shows for a platform: Connecting… while Hermes starts it live, else Hermes's.
    public func status(of platform: MessagingPlatform) -> MessagingPlatform.Status {
        if startingLive.contains(platform.id), !platform.hasSettled {
            return .starting(String(localized: "Connecting…"))
        }
        return platform.status
    }

    /// The app's name for a platform ID, Hermes's own when it's listed.
    public func name(of platformID: String) -> String {
        platform(platformID)?.name ?? platformID.capitalized
    }

    /// Reloads the platforms. Keeps the old list if the reload fails. Asked while a reload runs,
    /// it reloads once more after: `platforms.changed` may come mid-read, as an app connects.
    public func refresh() async {
        guard !refreshing else {
            refreshAgain = true
            return
        }
        refreshing = true
        defer { refreshing = false }
        repeat {
            refreshAgain = false
            await load()
        } while refreshAgain
    }

    private func load() async {
        struct Listing: Decodable { let platforms: [MessagingPlatform] }
        do {
            let reply = try await call("GET", "/api/messaging/platforms", nil, 30)
            let loaded = try reply.decode(Listing.self).platforms
            if loaded != platforms { platforms = loaded }
            // A catalog row Hermes changes the shape of mustn't hide the apps.
            let offered = (try? reply["available"]?.decode([MessagingCatalogApp].self)) ?? []
            if offered != catalog { catalog = offered }
            let starting = startingLive.filter { id in platform(id).map { !$0.hasSettled } ?? false }
            if starting != startingLive { startingLive = starting }
            phase = .ready
        } catch {
            if UsageOverview.isMissingRoute(error) {
                phase = .unsupported
            } else if phase != .ready {
                phase = .failed(AppModel.describe(error))
            }
        }
    }

    /// Reloads who waits and who's allowed. Keeps the old lists if the reload fails.
    public func refreshPairing() async {
        guard !refreshingPairing else { return }
        refreshingPairing = true
        defer { refreshingPairing = false }
        struct Listing: Decodable {
            let pending: [PairingRequest]
            let approved: [PairedUser]
        }
        do {
            let loaded = try await call("GET", "/api/pairing", nil, 30).decode(Listing.self)
            // Requests from before Hermes gave them IDs can be approved only with their code.
            show(pending: loaded.pending.filter { !$0.requestId.isEmpty }, paired: loaded.approved)
            pairingPhase = .ready
        } catch {
            if UsageOverview.isMissingRoute(error) {
                pairingPhase = .unsupported
            } else if pairingPhase != .ready {
                pairingPhase = .failed(AppModel.describe(error))
            }
        }
    }

    /// Runs Hermes's own test of a platform.
    public func test(_ platform: MessagingPlatform) async {
        checks[platform.id] = .running
        do {
            let reply = try await call("POST", "/api/messaging/platforms/\(Self.escape(platform.id))/test", nil, 60)
            let message = reply["message"]?.stringValue ?? ""
            if reply["ok"]?.boolValue != true {
                checks[platform.id] = .failed(message.isEmpty ? String(localized: "It isn't connected.") : message)
            } else if reply["auth_posture"]?.stringValue == "deny_all" {
                checks[platform.id] = .warning(message)
            } else {
                checks[platform.id] = .passed(message.isEmpty ? String(localized: "It's connected.") : message)
            }
        } catch {
            checks[platform.id] = .failed(String(localized: "Couldn't test it: \(AppModel.describe(error))"))
        }
    }

    /// Lets the person in: they can message the Bots on that app from now on.
    public func approve(_ request: PairingRequest) async {
        guard !busy.contains(request.id) else { return }
        busy.insert(request.id)
        defer { busy.remove(request.id) }
        problem = nil
        do {
            let body: JSONValue = ["platform": .string(request.platform), "request_id": .string(request.requestId)]
            _ = try await call("POST", "/api/pairing/approve", body, 30)
            let user = PairedUser(platform: request.platform, userId: request.userId, userName: request.userName)
            show(pending: pending.filter { $0.id != request.id }, paired: paired + [user])
            await refreshPairing()
        } catch {
            problem = String(localized: "Couldn't approve \(request.displayName): \(AppModel.describe(error))")
            await refreshPairing()
        }
    }

    /// Hermes has no way to turn one request down: it forgets each after an hour. Denying hides it
    /// here meanwhile, on this device.
    public func deny(_ request: PairingRequest) {
        var denied = deniedIDs
        denied.insert(request.id)
        deniedIDs = denied
        requests.removeAll { $0.id == request.id }
    }

    /// Takes someone's access away. They'd have to ask again.
    public func revoke(_ user: PairedUser) async {
        guard !busy.contains(user.id) else { return }
        busy.insert(user.id)
        defer { busy.remove(user.id) }
        problem = nil
        do {
            let body: JSONValue = ["platform": .string(user.platform), "user_id": .string(user.userId)]
            _ = try await call("POST", "/api/pairing/revoke", body, 30)
            show(pending: pending, paired: paired.filter { $0.id != user.id })
            await refreshPairing()
        } catch {
            problem = String(localized: "Couldn't remove \(user.displayName): \(AppModel.describe(error))")
        }
    }

    /// A Telegram bot you made yourself with @BotFather: its token, and the Telegram user IDs that
    /// may message it. Hermes starts it without a restart when it can, and the app then shows
    /// Connecting… until `platforms.changed` says how it went. `nil` if it didn't save;
    /// `problem` then says why, with the token taken out. The token is sent and never kept.
    public func connectTelegram(token: String, userIDs: [String]) async -> MessagingRestart? {
        let token = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty, !userIDs.isEmpty else { return nil }
        problem = nil
        let env: JSONValue = [
            "TELEGRAM_BOT_TOKEN": .string(token), "TELEGRAM_ALLOWED_USERS": .string(userIDs.joined(separator: ",")),
        ]
        do {
            let reply = try await call("PUT", "/api/messaging/platforms/telegram", ["enabled": true, "env": env], 60)
            let outcome = MessagingRestart(saved: reply)
            if outcome == .connecting { startingLive.insert("telegram") }
            await refresh()
            return outcome
        } catch {
            problem = String(
                localized:
                    "Couldn't save the token: \(VaultRedaction.scrub(AppModel.describe(error), removing: [token]))")
            return nil
        }
    }

    /// What was shown goes: another gateway's, or nobody's after signing out.
    func clear() {
        phase = .loading
        pairingPhase = .loading
        platforms = []
        pending = []
        requests = []
        paired = []
        checks = [:]
        busy = []
        problem = nil
        startingLive = []
        catalog = []
        installing = nil
    }

    func show(pending: [PairingRequest], paired: [PairedUser]) {
        self.pending = pending
        self.paired = paired
        // A request Hermes no longer lists needn't be remembered as denied.
        let denied = deniedIDs.intersection(pending.map(\.id))
        if denied != deniedIDs { deniedIDs = denied }
        requests = pending.filter { !denied.contains($0.id) }
        pairingPhase = .ready
    }

    /// Denied here, by gateway: a request's ID is Hermes's, and another gateway's could match.
    private var deniedIDs: Set<String> {
        get {
            guard let key = deniedKey else { return [] }
            return Set(defaults.stringArray(forKey: key) ?? [])
        }
        set {
            guard let key = deniedKey else { return }
            if newValue.isEmpty {
                defaults.removeObject(forKey: key)
            } else {
                defaults.set(newValue.sorted(), forKey: key)
            }
        }
    }

    private var deniedKey: String? { gatewayKey().map { "messaging.denied.\($0)" } }

    static func escape(_ component: String) -> String {
        component.addingPercentEncoding(withAllowedCharacters: .urlUnreservedCharacters) ?? component
    }
}

/// One call to the gateway's dashboard routes: method, path, JSON body and timeout, answering the
/// JSON reply. The demo and the tests answer without a gateway.
typealias MessagingCall =
    @MainActor (
        _ method: String, _ path: String, _ body: JSONValue?, _ timeout: TimeInterval
    ) async throws -> JSONValue

extension MessagingApps {
    static func live(_ auth: @escaping @MainActor () -> AuthSession?) -> MessagingCall {
        { method, path, body, timeout in
            guard let auth = auth() else { throw GatewayError.disconnected }
            return try await auth.json(JSONValue.self, path: path, method: method, body: body, timeout: timeout)
        }
    }
}
