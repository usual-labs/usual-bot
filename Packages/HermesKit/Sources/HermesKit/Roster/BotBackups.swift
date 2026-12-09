import Foundation

/// Whether the gateway in use can back up and restore Bots, asked of the gateway itself, never read
/// from its version. Asked when a profile or New Bot opens, and again after a while, as Hermes can
/// be updated under the app.
@MainActor @Observable
public final class BotBackups {
    @ObservationIgnored private let auth: @MainActor () -> AuthSession?
    @ObservationIgnored private let isDemo: @MainActor () -> Bool
    private var found: (gateway: String, support: BotBackupSupport)?
    @ObservationIgnored private var askedAt: (gateway: String, at: ContinuousClock.Instant)?

    /// How long an answer stands before the next open asks again.
    static let recheck: Duration = .seconds(600)

    init(auth: @escaping @MainActor () -> AuthSession?, isDemo: @escaping @MainActor () -> Bool) {
        self.auth = auth
        self.isDemo = isDemo
    }

    /// Neither, until the gateway in use has answered.
    public var support: BotBackupSupport {
        if isDemo() { return BotBackupSupport(canBackUp: true, canRestore: true) }
        guard let found, found.gateway == auth()?.gateway.baseURL.absoluteString else { return BotBackupSupport() }
        return found.support
    }

    public func check() async {
        guard !isDemo(), let auth = auth() else { return }
        let gateway = auth.gateway.baseURL.absoluteString
        if let askedAt, askedAt.gateway == gateway, ContinuousClock.now - askedAt.at < Self.recheck { return }
        askedAt = (gateway, .now)
        guard let support = await BotBackupRoutes.support(on: auth) else {
            // Not asked after all: the next open tries again.
            askedAt = nil
            return
        }
        found = (gateway, support)
    }
}
