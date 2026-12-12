import Foundation

/// `GET /api/hermes/update/check`: whether a newer Hermes is out, and whether Hermes can update
/// itself in place (`can_apply`, git installs only; Docker, apt and managed installs update
/// elsewhere).
public struct HermesUpdateCheck: Decodable, Sendable, Equatable {
    public var currentVersion: String?
    public var sourceVersion: String?
    public var updateAvailable: Bool
    public var canApply: Bool
    /// A newer build stepping back to the release (`rollback_to`): never offered as an update.
    public var rollbackTo: String?

    public init(
        currentVersion: String? = nil, sourceVersion: String? = nil, updateAvailable: Bool, canApply: Bool,
        rollbackTo: String? = nil
    ) {
        self.currentVersion = currentVersion
        self.sourceVersion = sourceVersion
        self.updateAvailable = updateAvailable
        self.canApply = canApply
        self.rollbackTo = rollbackTo
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        currentVersion = try? container.decodeIfPresent(String.self, forKey: .currentVersion)
        sourceVersion = try? container.decodeIfPresent(String.self, forKey: .sourceVersion)
        updateAvailable = (try? container.decodeIfPresent(Bool.self, forKey: .updateAvailable)) ?? false
        canApply = (try? container.decodeIfPresent(Bool.self, forKey: .canApply)) ?? false
        rollbackTo = try? container.decodeIfPresent(String.self, forKey: .rollbackTo)
    }

    private enum CodingKeys: String, CodingKey {
        case currentVersion, sourceVersion, updateAvailable, canApply, rollbackTo
    }

    /// Worth a row: newer, and something the app can start.
    public var isOffered: Bool { updateAvailable && canApply && rollbackTo == nil }
}

/// Where an update the app started has got to.
public enum HermesUpdateProgress: Equatable, Sendable {
    case starting
    /// Hermes waits for running replies and routines to end before it changes anything.
    case waiting(count: Int)
    case updating
    /// The gateway is down between the old Hermes and the new one.
    case restarting
    case done(version: String?)
    case cancelled
    case failed(String)

    /// Still going, so the row shows progress rather than a button.
    public var isRunning: Bool {
        switch self {
        case .starting, .waiting, .updating, .restarting: true
        case .done, .cancelled, .failed: false
        }
    }

    /// Hermes takes Cancel only before it changes files; once the gateway is down it's too late.
    public var canCancel: Bool {
        switch self {
        case .starting, .waiting, .updating: true
        default: false
        }
    }

    /// What one poll found: the newest receipt (`/api/hermes/update/receipt`'s `summary`), which
    /// counts only when it names this run, and how much work Hermes is waiting on.
    static func read(receipt: UpdateReceiptSummary?, actionID: String, waitingOn count: Int?) -> Self {
        if let receipt, receipt.actionId == actionID {
            switch receipt.outcome {
            case "success", "partial": return .done(version: receipt.postVersion)
            case "failed", "interrupted":
                return .failed(String(localized: "Hermes couldn't update. It's still on the version it had."))
            case "cancelled": return .cancelled
            default: break
            }
        }
        if let count, count > 0 { return .waiting(count: count) }
        return .updating
    }
}

/// `/api/hermes/update/receipt`'s `summary`, the part the app reads.
struct UpdateReceiptSummary: Decodable, Sendable, Equatable {
    var outcome: String?
    var actionId: String?
    var postVersion: String?
}

struct UpdateReceiptReply: Decodable, Sendable {
    var summary: UpdateReceiptSummary?
}

/// `/api/hermes/update/active-work`: replies and routines an update would wait for.
struct UpdateActiveWork: Decodable, Sendable {
    var count: Int
}

/// `POST /api/hermes/update`: `ok` with the run's `action_id`, or a refusal and why.
struct UpdateStarted: Decodable, Sendable {
    var ok: Bool
    var actionId: String?
    var message: String?
}

/// `GET /api/model/info` for the main Bot: the model a new chat runs on.
public struct MainModelInfo: Decodable, Sendable, Equatable {
    public var model: String?
    public var provider: String?

    public init(model: String?, provider: String?) {
        self.model = model
        self.provider = provider
    }

    /// "Nous Portal · Hermes 4": the provider by its usual name, then the model.
    public var label: String? {
        guard let model = model?.nonBlank else { return nil }
        guard let provider = provider?.nonBlank else { return model }
        return "\(Self.providerName(provider)) · \(model)"
    }

    /// Hermes's provider IDs by the names people know them by. Others show as Hermes spells them.
    static func providerName(_ id: String) -> String {
        switch id.lowercased() {
        case "nous": "Nous Portal"
        case "anthropic": "Anthropic"
        case "openai": "OpenAI"
        case "openai-codex": "ChatGPT"
        case "openrouter": "OpenRouter"
        case "gemini", "google": "Google"
        case "xai": "xAI"
        case "ai-gateway": "Vercel AI Gateway"
        case "custom": String(localized: "Custom")
        default: id
        }
    }
}
