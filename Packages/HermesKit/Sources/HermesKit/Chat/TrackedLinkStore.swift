import Foundation

/// The live state of the pull requests and issues replies link to, asked of the gateway only when
/// a chip shows (never in the background), with the Bot's own GitHub or Linear access, so the app
/// holds no tokens. Answers are kept a few minutes per gateway and Bot. A gateway without the
/// routes (before Hermes 1.0) isn't asked again while the app runs.
@MainActor
public final class TrackedLinkStore {
    /// The demo: it asks nothing, and its links show made-up states.
    public internal(set) var isDemo = false

    private let gateway: @MainActor () -> String?
    private let now: @MainActor () -> Date
    private let fetch: @MainActor (_ path: String) async throws -> JSONValue
    /// By gateway, Bot and link. A nil status is a lookup that failed, kept so a chip scrolling
    /// back doesn't ask again at once.
    private var answers: [String: (status: TrackedLinkStatus?, at: Date)] = [:]
    private var loading: [String: Task<TrackedLinkStatus?, Never>] = [:]
    /// Gateways that answered that they have no such route.
    private var unsupported: Set<String> = []

    /// As the gateway's own cache keeps an open pull request's state.
    static let freshFor: TimeInterval = 5 * 60
    static let failedFor: TimeInterval = 2 * 60
    /// Enough for a long chat's links without growing for ever.
    static let limit = 200

    init(
        gateway: @escaping @MainActor () -> String?,
        now: @escaping @MainActor () -> Date = { .now },
        fetch: @escaping @MainActor (_ path: String) async throws -> JSONValue
    ) {
        self.gateway = gateway
        self.now = now
        self.fetch = fetch
    }

    convenience init(auth: @escaping @MainActor () -> AuthSession?, gateway: @escaping @MainActor () -> String?) {
        self.init(gateway: gateway) { path in
            guard let auth = auth() else { throw GatewayError.disconnected }
            return try await auth.json(JSONValue.self, path: path, timeout: 20)
        }
    }

    /// What `link` is now, as `profile`'s Bot sees it; nil when it can't be told, and the link
    /// shows as written.
    public func status(of link: TrackedLink, profile: String) async -> TrackedLinkStatus? {
        if isDemo { return DemoTrackedLinks.status(of: link) }
        guard let gateway = gateway(), !unsupported.contains(gateway) else { return nil }
        let key = gateway + "\u{0}" + profile + "\u{0}" + link.key
        if let entry = answers[key],
            now().timeIntervalSince(entry.at) < (entry.status == nil ? Self.failedFor : Self.freshFor)
        {
            return entry.status
        }
        if let task = loading[key] { return await task.value }
        let fetch = fetch
        let path = link.path(profile: profile)
        let task = Task { [weak self] () -> TrackedLinkStatus? in
            do {
                let json = try await fetch(path)
                let status = TrackedLinkStatus(json, for: link)
                self?.keep(status, for: key)
                return status
            } catch GatewayError.disconnected, GatewayError.cancelled {
                // Offline, or signed out while it was asked: ask again when the chip next shows.
                return nil
            } catch {
                if Task.isCancelled { return nil }
                // A page instead of JSON is a gateway that serves its web app for unknown paths.
                if UsageOverview.isMissingRoute(error) || Self.isPage(error) {
                    self?.unsupported.insert(gateway)
                } else {
                    self?.keep(nil, for: key)
                }
                return nil
            }
        }
        loading[key] = task
        let status = await task.value
        loading[key] = nil
        return status
    }

    /// Whether `link` already has an answer that's still fresh, so its chip draws at once.
    public func kept(_ link: TrackedLink, profile: String) -> TrackedLinkStatus? {
        if isDemo { return DemoTrackedLinks.status(of: link) }
        guard let gateway = gateway(),
            let entry = answers[gateway + "\u{0}" + profile + "\u{0}" + link.key],
            now().timeIntervalSince(entry.at) < Self.freshFor
        else { return nil }
        return entry.status
    }

    private static func isPage(_ error: any Error) -> Bool {
        if case .invalidResponse = error as? GatewayError { true } else { false }
    }

    private func keep(_ status: TrackedLinkStatus?, for key: String) {
        if answers.count >= Self.limit {
            let current = now()
            answers = answers.filter { current.timeIntervalSince($0.value.at) < Self.freshFor }
            if answers.count >= Self.limit { answers.removeAll() }
        }
        answers[key] = (status, now())
    }

    /// Signing out forgets every answer, and whether a gateway has the routes, as it may be
    /// updated before the next sign-in.
    func clear() {
        answers = [:]
        unsupported = []
        for task in loading.values { task.cancel() }
        loading = [:]
    }
}

/// The demo's links (`Demo.swift`'s reply in Forge's chat): a merged and an open pull request, a
/// GitHub issue (which Hermes can't look up), and web pages. The Linear issue is for tests.
enum DemoTrackedLinks {
    static let pullRequest = "https://github.com/usual-demo/docs-site/pull/128"
    static let openPullRequest = "https://github.com/usual-demo/docs-site/pull/131"
    static let issue = "https://github.com/usual-demo/docs-site/issues/254"
    static let page = "https://docs.example.com/write"
    static let longPage = "https://search-metrics.example.com/reports/weekly/latency"
    static let dashboard = "https://grafana.example.com/d/8f3a2c/search?from=now-7d"
    static let linearIssue = "https://linear.app/usual-demo/issue/DOC-42/rank-exact-titles-first"

    static func status(of link: TrackedLink) -> TrackedLinkStatus? {
        switch link {
        case .pullRequest(_, "docs-site", 128):
            TrackedLinkStatus(
                state: .merged, name: String(localized: "Merged"), title: "Build the docs index every night")
        case .pullRequest(_, "docs-site", 131):
            TrackedLinkStatus(
                state: .open, name: String(localized: "Open"), title: "Backfill the search index in batches")
        case .linearIssue("usual-demo", "DOC-42"):
            TrackedLinkStatus(state: .started, name: "In Progress", title: "Rank exact title matches first")
        default:
            nil
        }
    }
}
