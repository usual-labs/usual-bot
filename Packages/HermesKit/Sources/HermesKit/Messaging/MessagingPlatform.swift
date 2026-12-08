import Foundation

/// A messaging app Hermes knows (Telegram, Discord, WhatsApp…), as `GET /api/messaging/platforms`
/// reports it for the main Bot's profile.
public struct MessagingPlatform: Identifiable, Equatable, Sendable, Decodable {
    /// Hermes's name for it, such as `telegram`.
    public let id: String
    public let name: String
    public let description: String?
    /// The saved setup turns it on.
    public let enabled: Bool
    /// Its credentials are saved.
    public let configured: Bool
    /// Hermes's messaging side is running.
    public let gatewayRunning: Bool
    /// Hermes's own word for it: `connected`, `disabled`, `not_configured`, `pending_restart`,
    /// `gateway_stopped`, `startup_failed`, or an adapter's state such as `retrying` or `fatal`.
    public let state: String?
    public let errorMessage: String?

    public init(
        id: String, name: String, description: String? = nil, enabled: Bool, configured: Bool,
        gatewayRunning: Bool = true, state: String?, errorMessage: String? = nil
    ) {
        self.id = id
        self.name = name
        self.description = description
        self.enabled = enabled
        self.configured = configured
        self.gatewayRunning = gatewayRunning
        self.state = state
        self.errorMessage = errorMessage
    }

    /// What the page shows beside its name.
    public enum Status: Equatable, Sendable {
        case connected
        case off
        /// On its way: connecting, reconnecting, or waiting for Hermes to restart.
        case starting(String)
        /// Not working, and why, in one line.
        case failing(String)
    }

    public var status: Status {
        switch state {
        case "connected", "shared": return .connected
        case "disabled": return .off
        case "not_configured": return .failing(String(localized: "Setup isn't finished."))
        case "pending_restart": return .starting(String(localized: "Starts when Hermes restarts."))
        case "connecting": return .starting(String(localized: "Connecting…"))
        case "retrying": return .starting(String(localized: "Reconnecting…"))
        case "gateway_stopped": return .failing(String(localized: "Hermes's messaging isn't running."))
        default:
            if let reason = Self.firstLine(errorMessage) { return .failing(reason) }
            if !enabled { return .off }
            return .failing(String(localized: "Not connected."))
        }
    }

    /// Set up at all: on, or switched off with its credentials kept.
    public var isSetUp: Bool { enabled || configured }

    /// Hermes's error text can run to several lines; the page shows the first.
    static func firstLine(_ text: String?) -> String? {
        guard let line = text?.split(whereSeparator: \.isNewline).first else { return nil }
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        return trimmed.isEmpty ? nil : trimmed
    }
}

/// Someone who messaged a Bot on a messaging app and waits for your OK (`GET /api/pairing`).
/// Hermes never sends the code they were given, only the request's ID.
public struct PairingRequest: Identifiable, Equatable, Sendable, Decodable {
    public let platform: String
    public let requestId: String
    public let userId: String
    public let userName: String?
    public let ageMinutes: Int?

    public var id: String { "\(platform)/\(requestId)" }

    public init(platform: String, requestId: String, userId: String, userName: String? = nil, ageMinutes: Int? = nil) {
        self.platform = platform
        self.requestId = requestId
        self.userId = userId
        self.userName = userName
        self.ageMinutes = ageMinutes
    }

    /// Their name if they have one, else their ID on the app.
    public var displayName: String {
        if let userName, !userName.isEmpty { return userName }
        return userId
    }
}

/// Someone allowed to message the Bots on a messaging app.
public struct PairedUser: Identifiable, Equatable, Sendable, Decodable {
    public let platform: String
    public let userId: String
    public let userName: String?

    public var id: String { "\(platform)/\(userId)" }

    public init(platform: String, userId: String, userName: String? = nil) {
        self.platform = platform
        self.userId = userId
        self.userName = userName
    }

    public var displayName: String {
        if let userName, !userName.isEmpty { return userName }
        return userId
    }
}

/// What connecting an app came to: Hermes restarted, started it at once, or waits for a restart.
public enum MessagingRestart: Equatable, Sendable {
    /// Hermes is restarting to start the app.
    case restarting
    /// Hermes started the app without a restart.
    case applied
    /// Saved, but Hermes didn't restart; it starts the app on its next restart.
    case needsRestart(String?)

    init(_ reply: JSONValue) {
        if reply["restart_started"]?.boolValue == true || reply["needs_restart"]?.boolValue == false {
            self = .restarting
        } else {
            self = .needsRestart(MessagingPlatform.firstLine(reply["restart_error"]?.stringValue))
        }
    }
}
