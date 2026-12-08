import Foundation

/// Asks an address whether Hermes answers there, through `GET /api/status`, which needs no
/// sign-in. Used to list the Hermes machines the app can find and to check one before a code is
/// shown for it. Reads only; never signs in.
public enum HermesProbe {
    /// What a Hermes said about itself.
    public struct Answer: Sendable, Equatable {
        /// The address that answered, port included.
        public let address: GatewayAddress
        public let version: String?
        /// Whether Hermes asks who you are: off, it serves only its own page on its own machine.
        public let signInRequired: Bool
        /// Whether it offers the browser sign-in for apps (`native_pkce`) that Usual Bot uses.
        public let nativeSignIn: Bool

        public init(address: GatewayAddress, version: String?, signInRequired: Bool, nativeSignIn: Bool) {
            self.address = address
            self.version = version
            self.signInRequired = signInRequired
            self.nativeSignIn = nativeSignIn
        }
    }

    /// A machine to ask: its name to show, its address, and its MagicDNS name when it has one.
    public struct Machine: Sendable, Equatable {
        public let name: String
        public let host: String
        public let dnsName: String?

        public init(name: String, host: String, dnsName: String? = nil) {
            self.name = name
            self.host = host
            self.dnsName = dnsName
        }
    }

    /// Long enough for a tailnet relay, short enough that a machine without Hermes doesn't hold
    /// the list up.
    public static let defaultTimeout: TimeInterval = 3
    /// The Webapp's default port, then the older dashboard's.
    static let ports = [9120, 9119]

    /// Asks `address`. Plain `http` without a port tries the Webapp's port, then the dashboard's;
    /// any other address is asked as it is. `nil` when nothing there answers like Hermes.
    public static func probe(
        _ address: GatewayAddress, session: any HTTPTransport = URLSession.shared,
        timeout: TimeInterval = HermesProbe.defaultTimeout
    ) async -> Answer? {
        for candidate in candidates(for: address) {
            if Task.isCancelled { return nil }
            if let answer = await ask(candidate, session: session, timeout: timeout) { return answer }
        }
        return nil
    }

    /// The Hermes on this Mac, at `127.0.0.1` on both ports, preferring one that offers sign-in.
    /// Short: a closed port refuses at once, and nothing else on this Mac should take long.
    public static func thisMac(session: any HTTPTransport = URLSession.shared, timeout: TimeInterval = 2) async
        -> Answer?
    {
        guard let here = try? GatewayAddress(parsing: "http://127.0.0.1") else { return nil }
        var answered: Answer?
        for candidate in candidates(for: here) {
            guard let answer = await ask(candidate, session: session, timeout: timeout) else { continue }
            if answer.nativeSignIn { return answer }
            if answered == nil { answered = answer }
        }
        return answered
    }

    /// Asks each machine, `limit` at a time, and lists those where Hermes answered, by name.
    public static func find(
        on machines: [Machine], session: any HTTPTransport, limit: Int = 8,
        timeout: TimeInterval = HermesProbe.defaultTimeout
    ) async -> [FoundHermes] {
        await withTaskGroup(of: FoundHermes?.self) { group in
            var waiting = machines.makeIterator()
            for _ in 0..<max(limit, 1) {
                guard let machine = waiting.next() else { break }
                group.addTask { await Self.look(at: machine, session: session, timeout: timeout) }
            }
            var found: [FoundHermes] = []
            for await result in group {
                if let result { found.append(result) }
                if let machine = waiting.next() {
                    group.addTask { await Self.look(at: machine, session: session, timeout: timeout) }
                }
            }
            return found.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        }
    }

    /// Its address on the default ports, then its MagicDNS name over `https`, where Tailscale
    /// Serve puts a Webapp that stays on the machine's loopback.
    static func look(at machine: Machine, session: any HTTPTransport, timeout: TimeInterval) async -> FoundHermes? {
        var addresses: [GatewayAddress] = []
        let host = machine.host.contains(":") ? "[\(machine.host)]" : machine.host
        if let address = try? GatewayAddress(parsing: "http://\(host)") { addresses.append(address) }
        if let name = machine.dnsName?.trimmingCharacters(in: CharacterSet(charactersIn: ".")), name.contains("."),
            let address = try? GatewayAddress(parsing: "https://\(name)")
        {
            addresses.append(address)
        }
        for address in addresses {
            if let answer = await probe(address, session: session, timeout: timeout) {
                return FoundHermes(name: machine.name, answer: answer)
            }
        }
        return nil
    }

    static func candidates(for address: GatewayAddress) -> [GatewayAddress] {
        guard address.baseURL.scheme?.lowercased() == "http", address.baseURL.port == nil,
            var parts = URLComponents(url: address.baseURL, resolvingAgainstBaseURL: false)
        else { return [address] }
        return ports.compactMap { port in
            parts.port = port
            return parts.url.flatMap { try? GatewayAddress(parsing: $0.absoluteString) }
        }
    }

    private static func ask(_ address: GatewayAddress, session: any HTTPTransport, timeout: TimeInterval) async
        -> Answer?
    {
        let request = URLRequest.json(address.url("/api/status"), timeout: timeout)
        guard let status = try? await session.json(GatewayStatus.self, for: request),
            // Every Hermes names its version here; another server's JSON doesn't.
            status.version != nil
        else { return nil }
        return Answer(
            address: address, version: status.version, signInRequired: status.authRequired,
            nativeSignIn: status.supportsNativeSignIn)
    }
}

/// A Hermes the app found, to connect to with one tap.
public struct FoundHermes: Sendable, Equatable, Identifiable {
    /// The machine's name, such as `mac-mini`.
    public let name: String
    public let answer: HermesProbe.Answer

    public init(name: String, answer: HermesProbe.Answer) {
        self.name = name
        self.answer = answer
    }

    public var id: GatewayAddress { answer.address }
    public var address: GatewayAddress { answer.address }
    public var version: String? { answer.version }
    /// The app can sign in to it: it offers the browser sign-in for apps.
    public var canSignIn: Bool { answer.nativeSignIn }
}

/// How other devices, such as an iPhone, can reach a gateway's address. Loopback stays on the
/// machine itself; anything else leaves it, though a firewall may still be in the way.
public enum GatewayReach: Sendable, Equatable {
    case tailnet
    case localNetwork
    case internet
    /// `127.0.0.1` or `localhost`: only the machine Hermes runs on.
    case thisMachineOnly

    public init(_ address: GatewayAddress) {
        if address.isLoopback {
            self = .thisMachineOnly
        } else if address.isTailnet {
            self = .tailnet
        } else if let host = address.baseURL.host(percentEncoded: false),
            GatewayAddress.isPrivate(host: host.trimmingCharacters(in: CharacterSet(charactersIn: "[]")))
        {
            self = .localNetwork
        } else {
            self = .internet
        }
    }

    /// Another device can reach the address at all.
    public var reachesOtherDevices: Bool { self != .thisMachineOnly }
}
