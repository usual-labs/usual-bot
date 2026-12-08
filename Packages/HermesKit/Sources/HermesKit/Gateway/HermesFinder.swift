import Foundation
import Observation

/// The Hermes machines the connect screen offers: on iPhone those on your tailnet, through the
/// built-in Tailscale; on the Mac, the Hermes on this Mac. The app supplies how to look.
@MainActor
@Observable
public final class HermesFinder {
    /// Where it looks, for the screen's heading.
    public enum Place: Sendable {
        case tailnet
        case thisMac
    }

    public let place: Place
    public private(set) var found: [FoundHermes] = []
    public private(set) var isSearching = false
    /// A search has finished, so an empty list means nothing answered.
    public private(set) var hasSearched = false
    @ObservationIgnored private let available: @MainActor () -> Bool
    @ObservationIgnored private let lookup: @Sendable () async -> [FoundHermes]
    @ObservationIgnored private var search: Task<Void, Never>?

    /// `isAvailable` says whether looking is possible now, such as built-in Tailscale being on;
    /// `lookup` does the looking, off the main actor.
    public init(
        place: Place, isAvailable: @escaping @MainActor () -> Bool = { true },
        lookup: @escaping @Sendable () async -> [FoundHermes]
    ) {
        self.place = place
        available = isAvailable
        self.lookup = lookup
    }

    /// Whether it can look now. Observed through whatever `isAvailable` reads.
    public var isAvailable: Bool { available() }

    /// Looks again, replacing a search under way.
    public func look() {
        search?.cancel()
        guard isAvailable else { return stop() }
        isSearching = true
        let lookup = lookup
        search = Task { [weak self] in
            let found = await lookup()
            guard !Task.isCancelled else { return }
            self?.show(found)
        }
    }

    /// Stops looking, e.g. when the screen goes.
    public func stop() {
        search?.cancel()
        search = nil
        isSearching = false
    }

    private func show(_ found: [FoundHermes]) {
        self.found = found
        isSearching = false
        hasSearched = true
    }

    /// The Hermes on this Mac, if `127.0.0.1` answers.
    public static func thisMac() -> HermesFinder {
        HermesFinder(place: .thisMac) {
            guard let address = try? GatewayAddress(parsing: "http://127.0.0.1"),
                let answer = await HermesProbe.probe(address)
            else { return [] }
            return [FoundHermes(name: String(localized: "This Mac"), answer: answer)]
        }
    }
}
