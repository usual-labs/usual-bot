import Foundation

/// What a setup code holds: a gateway's address and, maybe, the name it goes by. Never a token or
/// a password: whoever scans it still signs in the usual way, in the browser.
///
/// The code is a `usualbot://setup?address=<url>&name=<name>` link, so the iPhone's Camera opens
/// it in the app too. Anything else in the link is ignored.
public struct GatewaySetup: Equatable, Sendable {
    public let address: GatewayAddress
    public let name: String?

    /// The longest name a code may give a gateway.
    static let nameLimit = 60

    public enum Problem: Error, Equatable {
        /// Not a Usual Bot setup link at all, say a web page's code.
        case notSetupCode
        /// A setup link whose address the app won't use, for the reason the typed field gives.
        case address(GatewayAddress.ParseError)
    }

    public init(address: GatewayAddress, name: String? = nil) {
        self.address = address
        self.name = Self.clean(name)
    }

    /// Reads a link's `address` and `name`. Unlike a typed address, the code's must say `http://`
    /// or `https://`: a code is made by a program, so a missing scheme means it's malformed.
    public init(address text: String, name: String?) throws(Problem) {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let scheme = URLComponents(string: text)?.scheme?.lowercased(), scheme == "http" || scheme == "https"
        else { throw .address(text.isEmpty ? .empty : .invalid) }
        let address: GatewayAddress
        do throws(GatewayAddress.ParseError) {
            address = try GatewayAddress(parsing: text)
        } catch {
            throw .address(error)
        }
        self.init(address: address, name: name)
    }

    /// Reads what a scanned code says.
    public init(scanned text: String) throws(Problem) {
        guard let url = URL(string: text.trimmingCharacters(in: .whitespacesAndNewlines)),
            case .setup(let address, let name)? = AppLink(url)
        else { throw .notSetupCode }
        try self.init(address: address, name: name)
    }

    /// The link a code shows.
    public var url: URL {
        var parts = URLComponents()
        parts.scheme = "usualbot"
        parts.host = "setup"
        parts.queryItems = [URLQueryItem(name: "address", value: address.baseURL.absoluteString)]
        if let name { parts.queryItems?.append(URLQueryItem(name: "name", value: name)) }
        return parts.url!
    }

    /// What the app calls this gateway: its name, or its host.
    public var displayName: String { name ?? address.displayName }

    private static func clean(_ name: String?) -> String? {
        guard let name = name?.trimmingCharacters(in: .whitespacesAndNewlines).nonBlank else { return nil }
        return String(name.prefix(nameLimit))
    }
}

extension AppModel {
    /// What adding a scanned or linked gateway would do here.
    public enum SetupChoice: Equatable, Sendable {
        /// Sign in to it, beside the gateway in use if there is one.
        case add
        /// It's already on this device, but not in use.
        case switchTo(SavedGateway.ID)
        /// It's the gateway in use.
        case inUse
        /// This device already has two gateways.
        case full
    }

    public func setupChoice(for setup: GatewaySetup) -> SetupChoice {
        // Signed out, signing in decides: a saved gateway that lost its sign-in signs in again.
        guard isSignedIn else { return .add }
        if let saved = gateways.first(where: { $0.address == setup.address }) {
            return saved.id == activeGateway?.id ? .inUse : .switchTo(saved.id)
        }
        return canAddGateway ? .add : .full
    }

    /// Asks before adding the gateway a scanned code names. Nothing connects until you say yes.
    public func offerSetup(_ setup: GatewaySetup) {
        setupProblem = nil
        setupOffer = setup
    }

    /// A `usualbot://setup` link the app couldn't use says why.
    func offerSetup(address: String, name: String?) {
        do throws(GatewaySetup.Problem) {
            offerSetup(try GatewaySetup(address: address, name: name))
        } catch {
            showSetupProblem(Self.describe(error))
        }
    }

    /// Yes to the offered gateway: signs in to it in the browser, after leaving the one in use for
    /// the connect screen, whose Cancel comes back, as Add Gateway does.
    public func acceptSetup(presenter: any SignInPresenter) {
        guard let setup = setupOffer else { return }
        setupOffer = nil
        switch setupChoice(for: setup) {
        case .add:
            if isSignedIn { addGateway() }
            gatewayInput = setup.address.baseURL.absoluteString
            setupName = setup.name.map { (address: setup.address, name: $0) }
            // A sign-in under way would end after this one starts and put the screen back: stop it,
            // and leave the new address in the field to sign in with.
            if case .signingIn = session {
                cancelSignIn()
                return
            }
            signIn(presenter: presenter)
        case .switchTo(let id):
            switchTo(id)
        case .inUse, .full:
            break
        }
    }

    /// Why a picture or link couldn't be used, said the way a bad link is.
    public func showSetupProblem(_ text: String) {
        setupOffer = nil
        setupProblem = text
    }

    public func dismissSetup() {
        setupOffer = nil
        setupProblem = nil
    }

    /// The name a code gave `gateway`, once, for its new entry.
    func takeSetupName(for gateway: GatewayAddress) -> String? {
        defer { setupName = nil }
        guard let setupName, setupName.address == gateway else { return nil }
        return setupName.name
    }
}
