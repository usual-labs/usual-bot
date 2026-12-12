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

/// A Welcome screen that Bring Over, opened before sign-in, asks for: the address screen to
/// connect, or Get Hermes. The Welcome shows it and clears the request.
public enum FirstRunDetour: Sendable {
    case connect
    case getHermes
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

    init(_ answer: HermesProbe.Answer) {
        self.init(address: answer.address, version: answer.version, canSignIn: answer.nativeSignIn)
    }

    /// The Hermes on this Mac (`HermesProbe.thisMac`); `nil` when nothing answers.
    static func find(http: any HTTPTransport) async -> LocalHermes? {
        await HermesProbe.thisMac(session: http).map(LocalHermes.init)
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
