import Foundation

/// Holds one gateway's tokens and keeps the access token fresh.
///
/// Refresh tokens rotate and the gateway revokes the whole session when an old one is reused,
/// so at most one refresh runs at a time, across processes too (`TokenStore.refreshLock`), and
/// every rotation is written to the store at once.
public actor AuthSession {
    public nonisolated let gateway: GatewayAddress
    private var tokens: TokenSet
    private let store: any TokenStore
    private let http: any HTTPTransport
    private let now: @Sendable () -> Date
    private var refreshing: Task<TokenSet, any Error>?
    /// Off in the share extension, which iOS can end mid-request: a renewal the gateway made but
    /// this process never saved would leave the app replaying a spent refresh token, which signs
    /// you out. There a renewal throws `RenewalLeftToApp` instead.
    private let renews: Bool
    /// How a sign-in without a refresh token renews: a Hermes Cloud machine's pass, which the
    /// Hermes that lists the machine hands out (`AppModel+Cloud`). It's given the pass in use, which
    /// the machine may just have refused, so the answer is never that one again.
    private let renewal: Renewal?

    public typealias Renewal = @Sendable (_ current: String) async throws -> TokenSet

    /// What a session that doesn't renew throws where it would have renewed.
    public struct RenewalLeftToApp: Error {}

    /// Refresh this long before the access token expires.
    static let refreshMargin: TimeInterval = 60

    public init(
        gateway: GatewayAddress, tokens: TokenSet, store: any TokenStore, http: any HTTPTransport,
        now: @escaping @Sendable () -> Date = { Date() }, renews: Bool = true, renewal: Renewal? = nil
    ) {
        self.renews = renews
        self.renewal = renewal
        self.gateway = gateway
        self.tokens = tokens
        self.store = store
        self.http = http
        self.now = now
    }

    public var userID: String { tokens.userID }

    /// A valid access token, refreshing first when it is about to expire.
    public func accessToken() async throws -> String {
        if tokens.expires(within: Self.refreshMargin, now: now()) {
            return try await refresh().accessToken
        }
        return tokens.accessToken
    }

    /// Sends a JSON request with the bearer token. A 401 triggers one refresh and one retry.
    /// `timeout` is how long the gateway may stay silent, for routes that answer only when work ends.
    func json<T: Decodable & Sendable>(
        _ type: T.Type, path: String, method: String = "GET", body: (any Encodable & Sendable)? = nil,
        timeout: TimeInterval = 30
    ) async throws -> T {
        let request = URLRequest.json(
            gateway.url(path), method: method, body: body, bearer: try await accessToken(), timeout: timeout)
        do {
            return try await http.json(T.self, for: request)
        } catch GatewayError.http(status: 401, _) {
            let retry = URLRequest.json(
                gateway.url(path), method: method, body: body, bearer: try await refresh().accessToken,
                timeout: timeout)
            return try await http.json(T.self, for: retry)
        }
    }

    /// Sends `body` as it is, with `headers`, and returns a 2xx body as it came: for routes whose
    /// JSON keys are data, which `json`'s snake_case conversion would rewrite (`calendar_ids` in
    /// Hermes Mobile's request arguments). A 401 triggers one refresh and one retry.
    func raw(path: String, method: String, body: Data? = nil, headers: [String: String] = [:]) async throws -> Data {
        func request(_ bearer: String) -> URLRequest {
            var request = URLRequest.json(gateway.url(path), method: method, bearer: bearer)
            if let body {
                request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                request.httpBody = body
            }
            for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
            return request
        }
        do {
            return try await http.body(for: request(try await accessToken()))
        } catch GatewayError.http(status: 401, _) {
            return try await http.body(for: request(try await refresh().accessToken))
        }
    }

    /// Downloads a file's bytes with the bearer token. A 401 triggers one refresh and one retry.
    func download(path: String, timeout: TimeInterval = 120) async throws -> Data {
        func request(_ bearer: String) -> URLRequest {
            var request = URLRequest.json(gateway.url(path), bearer: bearer, timeout: timeout)
            request.setValue(nil, forHTTPHeaderField: "Accept")
            return request
        }
        do {
            return try await http.body(for: request(try await accessToken()))
        } catch GatewayError.http(status: 401, _) {
            return try await http.body(for: request(try await refresh().accessToken))
        }
    }

    /// Sends the request `make` builds around a bearer token, and returns a 2xx body as it came: for
    /// routes that take or answer something other than JSON. A 401 triggers one refresh and one retry.
    func body(_ make: @Sendable (_ bearer: String) -> URLRequest) async throws -> Data {
        do {
            return try await http.body(for: make(try await accessToken()))
        } catch GatewayError.http(status: 401, _) {
            return try await http.body(for: make(try await refresh().accessToken))
        }
    }

    /// A single-use, 30-second ticket for opening the JSON-RPC socket.
    func webSocketTicket() async throws -> String {
        struct Ticket: Decodable { let ticket: String }
        return try await json(Ticket.self, path: "/api/auth/ws-ticket", method: "POST").ticket
    }

    /// Rotates the tokens. Concurrent callers share one request.
    @discardableResult
    func refresh() async throws -> TokenSet {
        guard renews else { throw RenewalLeftToApp() }
        if let refreshing { return try await refreshing.value }
        let task = Task { try await performRefresh() }
        refreshing = task
        defer { refreshing = nil }
        return try await task.value
    }

    private func performRefresh() async throws -> TokenSet {
        struct Body: Encodable {
            let refreshToken: String
            let provider: String
        }
        if let renewal {
            let fresh = try await renewal(tokens.accessToken)
            tokens = fresh
            try? store.save(fresh, for: gateway)
            return fresh
        }
        let held = try await store.refreshLock?.acquire()
        defer { held?.release() }
        // Another process may have renewed since the pair here was read (the share extension
        // doesn't any more, but an older one did): then ours is spent, so take its pair, and
        // renew only if that's about to expire as well.
        if let stored = try? store.load(for: gateway), stored.refreshToken != tokens.refreshToken {
            tokens = stored
            if !stored.expires(within: Self.refreshMargin, now: now()) { return stored }
        }
        let request = URLRequest.json(
            gateway.url("/auth/native/refresh"), method: "POST",
            body: Body(refreshToken: tokens.refreshToken, provider: tokens.provider))
        let fresh: TokenSet
        do {
            fresh = try await http.json(TokenResponse.self, for: request).tokenSet
        } catch GatewayError.http(status: 401, _) {
            // The refresh token is spent or revoked: nothing left to retry with.
            try? store.delete(for: gateway)
            throw GatewayError.signInRequired
        }
        tokens = fresh
        // Persist before anyone uses the new pair, so a relaunch never replays the spent token.
        try? store.save(fresh, for: gateway)
        return fresh
    }

    /// Forgets the tokens on this device.
    public func signOut() {
        try? store.delete(for: gateway)
    }
}
