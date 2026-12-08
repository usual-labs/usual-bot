import Foundation

/// How someone said they're starting on the Welcome screen. Kept after sign-in, so what comes next
/// can suit them: bringing a bot over, or making a first Bot.
public enum FirstRunPath: String, Sendable {
    /// "I use Hermes": their Bots are already there.
    case hermes
    /// "I'm moving from another bot".
    case moving
    /// "I'm new to this".
    case new
}

/// A Hermes running on this Mac, found by asking its public `GET /api/status`, which needs no sign-in.
public struct LocalHermes: Equatable, Sendable {
    public var address: GatewayAddress
    public var version: String?
    /// It offers the browser sign-in this app uses. Without it, Web Access is off.
    public var canSignIn: Bool

    public init(address: GatewayAddress, version: String?, canSignIn: Bool) {
        self.address = address
        self.version = version
        self.canSignIn = canSignIn
    }

    /// The Webapp's port first (`webapp.port`'s default), then the standalone dashboard's.
    static let ports = [9120, 9119]

    /// The Hermes on this Mac, preferring one that offers sign-in; `nil` when nothing answers.
    static func find(http: any HTTPTransport) async -> LocalHermes? {
        var answered: LocalHermes?
        for port in ports {
            guard let address = try? GatewayAddress(parsing: "http://127.0.0.1:\(port)") else { continue }
            // Short: a closed port refuses at once, and nothing else on this Mac should take long.
            let request = URLRequest.json(address.url("/api/status"), timeout: 2)
            guard let status = try? await http.json(GatewayStatus.self, for: request),
                // Every Hermes sends its version, so another program's JSON on the port doesn't count.
                status.version != nil
            else { continue }
            let found = LocalHermes(address: address, version: status.version, canSignIn: status.supportsNativeSignIn)
            if found.canSignIn { return found }
            if answered == nil { answered = found }
        }
        return answered
    }
}

extension AppModel {
    /// Looks for Hermes on this Mac. `waiting` is Get Hermes asking again while it waits for one.
    public func lookForLocalHermes(waiting: Bool = false) async -> LocalHermes? {
        #if DEBUG
            // The demo contacts nothing: a made-up Hermes shows on the Welcome screen, and Get Hermes
            // keeps looking, so both can be seen.
            if isDemo {
                guard !waiting, let address = try? GatewayAddress(parsing: "http://127.0.0.1:9120") else { return nil }
                return LocalHermes(address: address, version: "0.23.6", canSignIn: true)
            }
        #endif
        return await LocalHermes.find(http: http)
    }

    /// Signs in to the Hermes on this Mac, as typing its address would.
    public func signIn(to local: LocalHermes, presenter: any SignInPresenter) {
        gatewayInput = local.address.baseURL.absoluteString
        signIn(presenter: presenter)
    }

    /// Clears the last sign-in problem, on leaving the address screen.
    public func dismissProblem() {
        problem = nil
    }
}
