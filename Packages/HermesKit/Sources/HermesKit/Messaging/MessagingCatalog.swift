import Foundation

/// A messaging app Hermes can add from its plugin catalog, such as Feishu, which left Hermes's
/// core in 1.0: the `available` rows of `GET /api/messaging/platforms`. Hermes lists only the
/// official and verified ones, and only those this home doesn't have yet.
public struct MessagingCatalogApp: Identifiable, Equatable, Sendable, Decodable {
    /// The catalog's name for it, which the install route takes.
    public let name: String
    public let title: String
    /// Its first sentence.
    public let summary: String?
    /// What Hermes's catalog wants you to know first, such as who runs the service, if anything.
    public let disclosure: String?
    /// Why Hermes won't add it from here, such as installs being turned off. Empty when it will.
    public let blockedReason: String?

    public var id: String { name }

    public init(
        name: String, title: String, summary: String? = nil, disclosure: String? = nil, blockedReason: String? = nil
    ) {
        self.name = name
        self.title = title
        self.summary = summary
        self.disclosure = disclosure
        self.blockedReason = blockedReason
    }

    /// Hermes adds it when asked. Otherwise the main Bot sets it up in its chat.
    public var canInstall: Bool { (blockedReason ?? "").isEmpty }
}

extension MessagingApps {
    /// Adds a catalog app and turns it on, with Hermes's own catalog install (a pinned version,
    /// checked first). It then lists as a messaging app to set up. `problem` says what went wrong,
    /// or what Hermes warned about.
    public func install(_ app: MessagingCatalogApp) async {
        guard installing == nil else { return }
        installing = app.id
        defer { installing = nil }
        problem = nil
        do {
            // It fetches the plugin and what it needs, which can take minutes.
            let path = "/api/messaging/catalog/\(Self.escape(app.name))/install"
            let reply = try await call("POST", path, .object([:]), 600)
            if reply["ok"]?.boolValue == false {
                let reason =
                    MessagingPlatform.firstLine(reply["error"]?.stringValue) ?? String(localized: "Hermes said no.")
                problem = String(localized: "Couldn't add \(app.title): \(reason)")
            } else if case .array(let warnings) = reply["warnings"],
                let warning = MessagingPlatform.firstLine(warnings.first?.stringValue)
            {
                problem = warning
            }
        } catch {
            problem = String(localized: "Couldn't add \(app.title): \(MessagingSetup.reason(error))")
        }
        await refresh()
    }
}
