import Foundation
import Observation

/// A Hermes Cloud machine, as the connected Hermes lists it from Nous.
public struct CloudMachine: Identifiable, Equatable, Sendable {
    public enum State: Equatable, Sendable {
        case running
        /// Asleep or stopped: opening it would wake it, so only Start does.
        case asleep
        case starting
    }

    public let id: String
    public let name: String
    /// The Nous account it's listed under, which Start and the pass name.
    public let account: String
    /// Its Webapp. Nous gives it one once it's set up.
    public let address: GatewayAddress?
    public let state: State

    public init(id: String, name: String, account: String, address: GatewayAddress?, state: State) {
        self.id = id
        self.name = name
        self.account = account
        self.address = address
        self.state = state
    }

    /// One of `/api/cloud/machines`' machines (`hermes_cli/cloud_agents/machines.py`). Not the
    /// Hermes asked (`self`), and not one it remembers but Nous no longer lists (`missing`).
    init?(row: JSONValue, account: String) {
        guard let id = row["id"]?.stringValue, row["self"]?.boolValue != true, row["missing"]?.boolValue != true
        else { return nil }
        self.id = id
        self.account = account
        name = row["name"]?.stringValue?.nonBlank ?? id
        address = row["dashboardUrl"]?.stringValue.flatMap { try? GatewayAddress(parsing: $0) }
        let status = row["status"]?.stringValue
        state =
            status == "STARTING"
            ? .starting
            : row["asleep"]?.boolValue == true || row["isSleeping"]?.boolValue == true || status != "RUNNING"
                ? .asleep : .running
    }
}

/// The Hermes Cloud machines a Hermes lists, for Settings › Gateway and Add Gateway. Read through
/// that Hermes's own routes (`hermes_cli/web_routers/cloud.py`), which run under its main Bot's
/// Nous sign-in. Reading the list never wakes a machine: only Start does, and only when you ask.
@MainActor
@Observable
public final class CloudMachines {
    public enum Phase: Equatable, Sendable {
        /// Not read yet, or the Hermes has no Cloud routes (before 1.0): nothing shows.
        case hidden
        /// The Hermes isn't signed in to Nous, or its sign-in can't open Cloud machines.
        case needsSignIn
        case ready
        case failed(String)
    }

    public private(set) var phase = Phase.hidden
    public private(set) var machines: [CloudMachine] = []
    public private(set) var isLoading = false
    /// The machine being started or added, and how far it got.
    public private(set) var adding: Adding?
    /// What went wrong adding one, under the list.
    public var problem: String?

    public struct Adding: Equatable, Sendable {
        public let id: CloudMachine.ID
        public let step: AddStep
    }

    public enum AddStep: Equatable, Sendable {
        case starting
        case connecting
    }

    /// The Hermes to ask, when there is one: the gateway in use, or the one Add Gateway left.
    let home: @MainActor () async -> AuthSession?
    /// How long to wait between looks while a machine starts.
    @ObservationIgnored var startPoll: Duration = .seconds(4)
    /// How many looks before giving up on a start.
    @ObservationIgnored var startLooks = 45
    @ObservationIgnored var isDemo = false
    /// Which Hermes `machines` came from, so another's list never shows under this one.
    @ObservationIgnored private var listedFrom: GatewayAddress?
    /// A sign-in to the Hermes Add Gateway left, made to ask it (`AppModel.cloudHome()`).
    @ObservationIgnored var borrowed: AuthSession?

    init(home: @escaping @MainActor () async -> AuthSession?) {
        self.home = home
    }

    /// Codes the Cloud routes answer when the Hermes's Nous sign-in can't list or open machines
    /// (`state.SIGN_IN_REFUSAL_CODES`).
    static let signInCodes: Set<String> = [
        "insufficient_scope", "cloud_scope_required", "portal_signin_required", "org_selection_required",
    ]

    /// Reads the list as the Hermes has it. A list older than a minute makes it list again in the
    /// background, which asks Nous, not the machines.
    public func load() async {
        if isDemo { return }
        guard let auth = await home() else { return clear() }
        if listedFrom != auth.gateway {
            phase = .hidden
            machines = []
            problem = nil
        }
        // A Hermes that hasn't listed yet answers while it lists: look again a few times.
        for look in 0..<firstLooks {
            if look > 0 { try? await Task.sleep(for: startPoll) }
            guard await read(auth, path: "/api/cloud/machines", method: "GET"), !Task.isCancelled else { return }
        }
    }

    /// How many times `load()` looks while the Hermes is still making its first list.
    @ObservationIgnored var firstLooks = 3

    /// Lists again now.
    public func refresh() async {
        if isDemo { return }
        guard let auth = await home() else { return }
        await read(auth, path: "/api/cloud/machines/refresh", method: "POST")
    }

    func clear() {
        if isDemo { return }
        phase = .hidden
        machines = []
        adding = nil
        problem = nil
        listedFrom = nil
        borrowed = nil
    }

    /// Reads the list. Answers whether the Hermes is still making its first one.
    @discardableResult
    private func read(_ auth: AuthSession, path: String, method: String) async -> Bool {
        guard !isLoading else { return false }
        isLoading = true
        defer { isLoading = false }
        do {
            let body = try await auth.json(JSONValue.self, path: path, method: method)
            guard await home()?.gateway == auth.gateway else { return false }
            listedFrom = auth.gateway
            return apply(body)
        } catch GatewayError.http(status: 404, _), GatewayError.invalidResponse {
            // Before Hermes 1.0, or a Hermes without the Webapp's Cloud routes (which may answer
            // with its page rather than JSON).
            phase = .hidden
            machines = []
        } catch GatewayError.http(status: 409, _) {
            // Not signed in to Nous (`PORTAL_SIGNIN_STATUS`).
            phase = .needsSignIn
            machines = []
        } catch {
            if phase != .ready { phase = .failed(AppModel.describe(error)) }
        }
        return false
    }

    /// The install account's machines; only the first account, the one this Hermes signs in as.
    /// Answers whether the Hermes is still making its first list.
    @discardableResult
    func apply(_ body: JSONValue) -> Bool {
        guard case .array(let accounts) = body["accounts"], let first = accounts.first else {
            phase = .needsSignIn
            machines = []
            return false
        }
        let account = first["account"]?["id"]?.stringValue ?? ""
        if let code = first["errorCode"]?.stringValue, Self.signInCodes.contains(code) {
            phase = .needsSignIn
            machines = []
            return false
        }
        var rows: [JSONValue] = []
        if case .array(let listed) = first["machines"] { rows = listed }
        // A failed listing keeps the last good machines, so an error with none says so.
        if rows.isEmpty, let error = first["error"]?.stringValue?.nonBlank {
            if phase != .ready { phase = .failed(error) }
            return false
        }
        machines = rows.compactMap { CloudMachine(row: $0, account: account) }
        phase = .ready
        return rows.isEmpty && first["listedAt"]?.intValue == nil
    }

    // MARK: - Starting and passes

    /// Starts `machine` if it's asleep, then waits until Nous says it's running, with its Webapp.
    /// Only ever from a tap you confirmed: it runs on your Hermes Cloud plan.
    func start(_ machine: CloudMachine) async throws -> CloudMachine {
        guard let auth = await home() else { throw GatewayError.disconnected }
        adding = Adding(id: machine.id, step: .starting)
        if machine.state == .asleep {
            _ = try await auth.json(
                JSONValue.self,
                path: "/api/cloud/agents/\(Self.escaped(machine.id))/start?account=\(Self.escaped(machine.account))",
                method: "POST", timeout: 60)
        }
        for _ in 0..<startLooks {
            await refresh()
            if let now = machines.first(where: { $0.id == machine.id }), now.state == .running, now.address != nil {
                return now
            }
            try await Task.sleep(for: startPoll)
        }
        throw CloudStartError.tookTooLong(machine.name)
    }

    func setAdding(_ step: AddStep?, for id: CloudMachine.ID) {
        adding = step.map { Adding(id: id, step: $0) }
    }

    /// A pass for `machine`, which its Webapp takes as a bearer. `rejected` is one the machine
    /// refused, so the Hermes mints a new one rather than hand it back.
    nonisolated static func pass(
        for machine: String, account: String, rejected: String?, from auth: AuthSession
    ) async throws -> TokenSet {
        struct Pass: Decodable, Sendable {
            let accessToken: String
            let expiresIn: Double?
        }
        var body: [String: JSONValue] = [:]
        if let rejected { body["rejectedToken"] = .string(rejected) }
        let pass = try await auth.json(
            Pass.self, path: "/api/cloud/agents/\(escaped(machine))/token?account=\(escaped(account))",
            method: "POST", body: body)
        return TokenSet(
            accessToken: pass.accessToken, refreshToken: "",
            expiresAt: Date.now.addingTimeInterval(pass.expiresIn ?? 300), provider: passProvider, userID: "")
    }

    /// `TokenSet.provider` of a sign-in that's a Cloud machine's pass.
    nonisolated static let passProvider = "hermes-cloud-pass"

    nonisolated static func escaped(_ part: String) -> String {
        var allowed = CharacterSet.urlQueryAllowed
        allowed.remove(charactersIn: "&=+/?#")
        return part.addingPercentEncoding(withAllowedCharacters: allowed) ?? part
    }

}

enum CloudStartError: LocalizedError {
    case tookTooLong(String)

    var errorDescription: String? {
        switch self {
        case .tookTooLong(let name):
            String(localized: "\(name) is still starting. Try again in a minute.")
        }
    }
}

#if DEBUG
    extension CloudMachines {
        /// Two made-up machines, one asleep. Starting one only pretends to.
        func showDemo() {
            isDemo = true
            startPoll = .milliseconds(1200)
            let account = "demo-account"
            machines = [
                CloudMachine(
                    id: "studio", name: "Studio", account: account,
                    address: try? GatewayAddress(parsing: "https://studio.hermes.example.com"), state: .running),
                CloudMachine(
                    id: "night-shift", name: "Night Shift", account: account,
                    address: try? GatewayAddress(parsing: "https://night-shift.hermes.example.com"), state: .asleep),
            ]
            phase = .ready
        }

        /// The demo's Start: a moment of starting, then running. It never contacts anything.
        func startDemo(_ machine: CloudMachine) async throws -> CloudMachine {
            adding = Adding(id: machine.id, step: .starting)
            machines = machines.map { $0.id == machine.id ? $0.with(.starting) : $0 }
            try await Task.sleep(for: startPoll)
            let running = machine.with(.running)
            machines = machines.map { $0.id == machine.id ? running : $0 }
            return running
        }
    }

    extension CloudMachine {
        fileprivate func with(_ state: State) -> CloudMachine {
            CloudMachine(id: id, name: name, account: account, address: address, state: state)
        }
    }
#endif
