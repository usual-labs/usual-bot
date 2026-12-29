import Foundation

/// Background time from iOS for work that must finish before the app is suspended, such as
/// closing built-in Tailscale's node. `begin` and `end` are the app's
/// `beginBackgroundTask`/`endBackgroundTask`; tests pass fakes.
@MainActor
public struct BackgroundTime {
    /// Starts holding time and returns its token. Calls `expired` when iOS takes it back.
    public let begin: (_ name: String, _ expired: @escaping @MainActor () -> Void) -> Int
    public let end: (Int) -> Void

    public init(
        begin: @escaping (_ name: String, _ expired: @escaping @MainActor () -> Void) -> Int,
        end: @escaping (Int) -> Void
    ) {
        self.begin = begin
        self.end = end
    }

    /// Holds time from now until `work` returns, or until iOS says it's up, whichever comes
    /// first. Begins before returning, so a caller that ends its own hold right after leaves no
    /// moment without one. At expiry the work goes on, frozen with the app.
    @discardableResult
    public func hold(_ name: String, while work: @escaping @Sendable () async -> Void) -> Task<Void, Never> {
        let held = Held(end: end)
        held.token = begin(name) { held.release() }
        return Task { @MainActor in
            await work()
            held.release()
        }
    }

    @MainActor private final class Held {
        let end: (Int) -> Void
        var token: Int?

        init(end: @escaping (Int) -> Void) { self.end = end }

        /// Once: the work's end and the expiry both come here.
        func release() {
            guard let token else { return }
            self.token = nil
            end(token)
        }
    }
}
