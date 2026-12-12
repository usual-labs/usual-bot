import Foundation
import Observation

/// What powers Hermes: the default model, the provider accounts it's signed in to, the API keys it
/// holds and your own endpoints. Read and changed through the Webapp's own routes, the ones the
/// official app's Models and Keys settings use (`hermes_cli/web_routers/models.py`, `oauth.py`,
/// `config_env.py`). Every route is the gateway's main profile, the one the Webapp runs as.
///
/// A saved key is never read back: `/api/env` gives only whether each is set (its preview isn't
/// even decoded), and `/api/env/reveal` isn't used.
@MainActor
@Observable
public final class ModelSetup {
    public enum Phase: Equatable, Sendable {
        case loading
        case ready
        /// The gateway's Hermes has no model routes.
        case unsupported
        case failed(String)
    }

    /// A provider and one of its models.
    public struct Choice: Equatable, Sendable {
        public let provider: String
        public let providerName: String
        public let model: String

        public init(provider: String, providerName: String, model: String) {
            self.provider = provider
            self.providerName = providerName
            self.model = model
        }
    }

    /// A provider Hermes signs in to with an account, rather than a key.
    public struct Account: Identifiable, Equatable, Sendable {
        public enum Flow: Equatable, Sendable {
            /// A code to enter on the provider's page.
            case deviceCode
            /// The provider's page, which comes back to the Hermes machine, or hands you a code.
            case browser
            /// Only on the Hermes machine, with `command`.
            case elsewhere
        }

        public let id: String
        public let name: String
        public let flow: Flow
        public let isSignedIn: Bool
        /// Hermes can sign it out from here.
        public let canSignOut: Bool
        /// What signs in on the Hermes machine, for `elsewhere`.
        public let command: String?
        /// Nous's free trial: Hermes 1.0 says its anonymous guest is logged in, but it's no account
        /// of yours, so it isn't `isSignedIn`, and signing in to Nous replaces it.
        public var isFreeTrial = false

        /// Whether the page lists it: anything signed in, and what the app can sign in to.
        public var isShown: Bool { isSignedIn || isFreeTrial || flow != .elsewhere }
    }

    /// A provider that takes an API key.
    public struct Key: Identifiable, Equatable, Sendable {
        public var id: String { name }
        /// The setting that holds it, such as `OPENROUTER_API_KEY`.
        public let name: String
        public let provider: String
        public let providerName: String
        public let isSet: Bool
        /// Where to get one.
        public let page: URL?
    }

    /// An OpenAI-compatible server of your own.
    public struct Endpoint: Identifiable, Equatable, Sendable {
        public let id: String
        public let name: String
        public let address: String
        public let model: String
        public let isInUse: Bool
    }

    /// A sign-in under way.
    public enum SignIn: Equatable, Sendable {
        case starting
        /// Enter `code` at `page`.
        case code(String, page: URL)
        /// Sign in at `page`; it returns to the Hermes machine, or shows a code to paste here.
        case browser(page: URL)
        case failed(String)
    }

    public internal(set) var phase: Phase = .loading
    /// The model new chats on the main Bot run on.
    public internal(set) var current: Choice?
    /// The providers Hermes can use now, with their models.
    public internal(set) var providers: [ModelProvider] = []
    /// `nil` when the gateway can't sign in to providers from here.
    public internal(set) var accounts: [Account]?
    /// `nil` when the gateway can't take keys from here.
    public internal(set) var keys: [Key]?
    /// Whether the gateway checks a key before it's saved (`/api/providers/validate`).
    public internal(set) var checksKeys = false
    /// `nil` when the gateway doesn't list them.
    public internal(set) var endpoints: [Endpoint]?
    /// Hermes's reason it can't reply with the default model (`setup.runtime_check`).
    public internal(set) var notWorking: String?
    /// The free model, when Hermes offers it (`ModelSetup+Free`).
    public internal(set) var freeModel: FreeModel?
    /// Whether Hermes replies on the free model now (`setup.runtime_check`'s `free_tier_route`).
    var freeRoute = false
    public internal(set) var signIns: [Account.ID: SignIn] = [:]
    /// Keys being checked.
    public internal(set) var checking: Set<Key.ID> = []
    /// The last change, in words.
    public var notice: String?
    /// The last change that didn't go through, in words.
    public var problem: String?

    let auth: @MainActor () -> AuthSession?
    let channel: @MainActor () -> JSONRPCChannel?
    /// The demo keeps everything in memory.
    var isDemo = false
    /// Sign-in sessions the gateway is running, by account.
    @ObservationIgnored var sessions: [Account.ID: String] = [:]
    @ObservationIgnored private var refreshing = false

    init(auth: @escaping @MainActor () -> AuthSession?, channel: @escaping @MainActor () -> JSONRPCChannel?) {
        self.auth = auth
        self.channel = channel
    }

    /// The default as one line: "Nous Portal · Hermes-4-405B".
    public var summary: String? {
        guard let current else { return nil }
        return current.model.isEmpty ? current.providerName : "\(current.providerName) · \(current.model)"
    }

    /// The provider's name as Hermes shows it.
    public func name(of provider: String) -> String {
        providers.first { $0.slug == provider }?.name ?? accounts?.first { $0.id == provider }?.name
            ?? keys?.first { $0.provider == provider }?.providerName ?? provider
    }

    /// Reads everything again. Keeps what it showed if a part can't be read.
    public func refresh() async {
        if isDemo { return }
        guard !refreshing, let auth = auth() else { return }
        refreshing = true
        defer { refreshing = false }
        let info: JSONValue
        do {
            info = try await auth.json(JSONValue.self, path: "/api/model/info")
        } catch GatewayError.http(status: 404, _) {
            phase = .unsupported
            return
        } catch {
            if phase != .ready { phase = .failed(AppModel.describe(error)) }
            return
        }
        if let options = try? await auth.json(JSONValue.self, path: "/api/model/options", timeout: 45),
            case .array(let rows) = options["providers"]
        {
            providers = rows.compactMap(ModelProvider.init(row:))
        }
        accounts = await read(auth, "/api/providers/oauth", keeping: accounts) { Self.accounts(in: $0) }
        keys = await read(auth, "/api/env", keeping: keys) { Self.keys(in: $0) }
        endpoints = await read(auth, "/api/providers/custom-endpoints", keeping: endpoints) {
            Self.endpoints(in: $0)
        }
        // Older Hermes saves keys unchecked; the app then doesn't take them (`save(_:for:)`).
        checksKeys = keys != nil
        let provider = info["provider"]?.stringValue ?? ""
        let model = info["model"]?.stringValue ?? ""
        current =
            provider.isEmpty && model.isEmpty
            ? nil : Choice(provider: provider, providerName: name(of: provider), model: model)
        await checkRuntime()
        await readFreeModel()
        phase = .ready
    }

    /// Asks Hermes whether the default model can reply. Silent on a gateway without the check.
    func checkRuntime() async {
        guard let channel = channel(), let result = try? await channel.call("setup.runtime_check", params: [:])
        else { return }
        notWorking =
            result["ok"]?.boolValue == false
            ? (result["error"]?.stringValue?.nonBlank ?? String(localized: "Hermes has no model it can use."))
            : nil
        freeRoute = result["free_tier_route"]?.boolValue == true
    }

    /// Makes `choice` the main Bot's model, and so new Bots'. A pricier model asks first.
    public func setDefault(_ choice: Choice, confirmed: Bool = false) async -> ModelSwitch {
        problem = nil
        if isDemo {
            current = choice
            notice = String(localized: "\(choice.model) is now the default.")
            return .switched
        }
        guard let auth = auth() else { return .failed(String(localized: "You're not connected to Hermes.")) }
        struct Assignment: Encodable, Sendable {
            let scope = "main"
            let provider: String
            let model: String
            let confirmExpensiveModel: Bool
        }
        do {
            let result = try await auth.json(
                JSONValue.self, path: "/api/model/set", method: "POST",
                body: Assignment(provider: choice.provider, model: choice.model, confirmExpensiveModel: confirmed),
                timeout: 60)
            if result["confirm_required"]?.boolValue == true {
                return .needsConfirmation(
                    result["confirm_message"]?.stringValue?.nonBlank
                        ?? String(localized: "\(choice.model) costs more than the model Hermes uses now."))
            }
            if result["ok"]?.boolValue == false {
                return .failed(result["error"]?.stringValue?.nonBlank ?? String(localized: "Hermes didn't change it."))
            }
            current = choice
            notice = String(localized: "\(choice.model) is now the default.")
            await checkRuntime()
            return .switched
        } catch {
            return .failed(AppModel.describe(error))
        }
    }

    /// Forgets the gateway's answers, for the next gateway.
    func clear() {
        if isDemo { return }
        phase = .loading
        current = nil
        providers = []
        accounts = nil
        keys = nil
        endpoints = nil
        notWorking = nil
        freeModel = nil
        freeRoute = false
        signIns = [:]
        sessions = [:]
        checking = []
        notice = nil
        problem = nil
    }

    /// One part of the page: `nil` when the gateway lacks the route, the old value when it fails.
    private func read<T>(
        _ auth: AuthSession, _ path: String, keeping old: T?, _ parse: (JSONValue) -> T
    ) async -> T? {
        do {
            return parse(try await auth.json(JSONValue.self, path: path))
        } catch GatewayError.http(status: 404, _) {
            return nil
        } catch {
            return old
        }
    }

    // MARK: - Reading Hermes's answers

    /// `GET /api/providers/oauth`.
    nonisolated static func accounts(in value: JSONValue) -> [Account] {
        guard case .array(let rows) = value["providers"] else { return [] }
        return rows.compactMap { row in
            guard let id = row["id"]?.stringValue?.nonBlank else { return nil }
            let flow: Account.Flow =
                switch row["flow"]?.stringValue {
                case "device_code": .deviceCode
                case "pkce": .browser
                default: .elsewhere
                }
            let loggedIn = row["status"]?["logged_in"]?.boolValue == true
            let freeTrial = loggedIn && row["status"]?["free_tier"]?.boolValue == true
            return Account(
                id: id, name: row["name"]?.stringValue?.nonBlank ?? id, flow: flow,
                isSignedIn: loggedIn && !freeTrial,
                canSignOut: row["disconnectable"]?.boolValue == true,
                command: row["cli_command"]?.stringValue?.nonBlank, isFreeTrial: freeTrial)
        }
    }

    /// `GET /api/env`: each provider's main key, whether it's set, and nothing of its value.
    nonisolated static func keys(in value: JSONValue) -> [Key] {
        guard case .object(let rows) = value else { return [] }
        var keys: [Key] = []
        for (name, row) in rows {
            guard row["provider_primary"]?.boolValue == true, row["advanced"]?.boolValue != true,
                let provider = row["provider"]?.stringValue?.nonBlank
            else { continue }
            let page = row["url"]?.stringValue.flatMap(URL.init(string:)).flatMap {
                ["https", "http"].contains($0.scheme?.lowercased() ?? "") ? $0 : nil
            }
            keys.append(
                Key(
                    name: name, provider: provider,
                    providerName: row["provider_label"]?.stringValue?.nonBlank ?? provider,
                    isSet: row["is_set"]?.boolValue == true, page: page))
        }
        return keys.sorted { $0.providerName.localizedStandardCompare($1.providerName) == .orderedAscending }
    }

    /// `GET /api/providers/custom-endpoints`. The key preview it carries is left alone.
    nonisolated static func endpoints(in value: JSONValue) -> [Endpoint] {
        guard case .array(let rows) = value["endpoints"] else { return [] }
        return rows.compactMap { row in
            guard let id = row["id"]?.stringValue?.nonBlank, let address = row["base_url"]?.stringValue?.nonBlank
            else { return nil }
            return Endpoint(
                id: id, name: row["name"]?.stringValue?.nonBlank ?? id, address: address,
                model: row["model"]?.stringValue ?? "", isInUse: row["is_current"]?.boolValue == true)
        }
    }

    static func escape(_ part: String) -> String {
        part.addingPercentEncoding(withAllowedCharacters: .urlUnreservedCharacters) ?? part
    }
}
