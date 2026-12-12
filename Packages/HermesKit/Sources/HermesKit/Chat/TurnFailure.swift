import Foundation

/// Why the Bot's last turn ended without a whole reply, in plain words, and the one thing to do
/// next. Read from `message.complete`'s `error_surface`, `failure_reason`, `billing`, `partial` and
/// `persisted_turn` (Hermes 0.23.0 and later, `agent/error_surface.py`). An older gateway sends
/// none of them: then the card shows Hermes's own text with Try Again, as the notice did before.
public struct TurnFailure: Equatable, Sendable {
    public enum Reason: Equatable, Sendable {
        /// The provider's sign-in ended, or it turned down the API key. `keyName` is the setting
        /// that holds the key, when Hermes said.
        case signIn(apiKey: Bool, keyName: String?)
        /// Out of credit or quota. `url` is the provider's billing page, when Hermes knows it.
        case billing(url: URL?)
        /// A rate or usage limit, with when it lifts if the provider said.
        case limit(resetsAt: Date?)
        /// The model can't take this: it's gone, the chat is too long for it, or it refused.
        case model
        /// Hermes has no provider it can use: none is set up, or the one named is unknown.
        case noModel
        /// The reply was cut off partway: it got too long, or the stream dropped.
        case cutOff
        /// You stopped the reply partway, or the gateway did as it restarted.
        case stopped
        /// Anything else, or a gateway too old to say.
        case other
    }

    /// The one button the card offers.
    public enum Action: Equatable, Sendable {
        /// Sign in to the provider again, in Hermes.
        case signInAgain
        /// Replace the provider's API key, in Hermes.
        case updateKey
        /// The provider's billing page.
        case openBilling(URL)
        case switchModel
        /// Sign in or add a key, on the Model page.
        case setUpModel
        case tryAgain
        /// Try again by itself once the limit lifts.
        case tryAgainAt(Date)
        /// Send Hermes's plain continue turn.
        case carryOn
    }

    /// The notice in the transcript the card stands for.
    public let noticeID: Int
    public let reason: Reason
    /// Hermes's code for it (`error_surface.code`, else `failure_reason`).
    public let code: String?
    /// Sending the same again can work.
    public let retryable: Bool
    /// The provider's name as Hermes shows it, such as "Anthropic".
    public let provider: String?
    /// The provider's ID, such as `openai-codex`.
    let providerID: String?
    public let model: String?
    /// What Hermes said went wrong, in its words.
    public let detail: String?
    /// Hermes stored your message before the turn failed, so Try Again can take it back and send
    /// it again rather than leave it twice in the chat.
    public let keepsMessage: Bool
    /// Hermes isn't sure it's credit: the same refusal can be a content filter
    /// (`billing_unverified`, or the billing block's `unverified`).
    let unverified: Bool

    init(
        noticeID: Int, reason: Reason, code: String? = nil, retryable: Bool = true, provider: String? = nil,
        providerID: String? = nil, model: String? = nil, detail: String? = nil, keepsMessage: Bool = false,
        unverified: Bool = false
    ) {
        self.noticeID = noticeID
        self.reason = reason
        self.code = code
        self.retryable = retryable
        self.provider = provider
        self.providerID = providerID
        self.model = model
        self.detail = detail
        self.keepsMessage = keepsMessage
        self.unverified = unverified
    }

    /// A failed turn's `message.complete`.
    init(failed payload: JSONValue, noticeID: Int) {
        // Either can come as `null`.
        let surface = payload["error_surface"].flatMap { $0 == .null ? nil : $0 }
        let billing = payload["billing"].flatMap { $0 == .null ? nil : $0 }
        let layer = surface?["layer"]?.stringValue
        let code = surface?["code"]?.stringValue?.nonBlank ?? payload["failure_reason"]?.stringValue?.nonBlank
        let providerID = surface?["provider"]?.stringValue?.nonBlank ?? billing?["provider"]?.stringValue?.nonBlank
        self.noticeID = noticeID
        self.code = code
        retryable = surface?["retryable"]?.boolValue ?? (payload["recoverable"]?.boolValue != false)
        self.providerID = providerID
        provider =
            surface?["provider_label"]?.stringValue?.nonBlank ?? billing?["provider_label"]?.stringValue?.nonBlank
            ?? providerID
        model = surface?["model"]?.stringValue?.nonBlank ?? billing?["model"]?.stringValue?.nonBlank
        keepsMessage = payload["persisted_turn"]?["user_row_id"]?.intValue != nil
        unverified = code == "billing_unverified" || billing?["unverified"]?.boolValue == true
        let partial = payload["partial"]?.boolValue == true
        // With part of a reply, `text` is the reply and `error` what went wrong.
        detail =
            payload["error"]?.stringValue?.nonBlank ?? billing?["message"]?.stringValue?.nonBlank
            ?? (partial ? nil : payload["text"]?.stringValue?.nonBlank)
        reason = Self.reason(
            layer: layer, code: code, surface: surface, billing: billing, providerID: providerID, partial: partial)
    }

    /// A reply you, or a restart, stopped after it had said something.
    static func stopped(noticeID: Int) -> TurnFailure {
        TurnFailure(noticeID: noticeID, reason: .stopped)
    }

    /// Providers that only take a sign-in, never a pasted key, for an older gateway that doesn't
    /// say `auth_kind` (Hermes desktop's `OAUTH_ONLY_PROVIDERS`).
    private static let signInOnly: Set<String> = ["nous", "openai-codex", "xai-oauth", "minimax-oauth"]

    private static func reason(
        layer: String?, code: String?, surface: JSONValue?, billing: JSONValue?, providerID: String?, partial: Bool
    ) -> Reason {
        let code = code ?? ""
        if ["invalid_provider", "no_provider_configured", "provider_not_configured"].contains(code) { return .noModel }
        if layer == "auth" || ["auth", "auth_permanent"].contains(code) {
            let kind = surface?["auth_kind"]?.stringValue
            let apiKey = kind.map { $0 == "api_key" } ?? !signInOnly.contains(providerID?.lowercased() ?? "")
            return .signIn(apiKey: apiKey, keyName: surface?["api_key_env"]?.stringValue?.nonBlank)
        }
        // Before billing: Hermes sends a plan's used-up window as `layer: "billing"`, with a billing
        // block, and the code is what tells it from an empty account (`agent/error_surface.py`).
        if ["usage_window", "rate_limit", "upstream_rate_limit", "free_tier_rate_limited"].contains(code) {
            let seconds =
                surface?["resets_at"]?.numeric ?? surface?["usage_limit"]?["resets_at_ms"]?.numeric.map { $0 / 1000 }
            return .limit(resetsAt: seconds.flatMap { $0 > 0 ? Date(timeIntervalSince1970: $0) : nil })
        }
        if billing != nil || layer == "billing" || ["billing", "billing_unverified", "free_plan_limit"].contains(code) {
            let link = (billing?["billing_url"]?.stringValue ?? surface?["billing_url"]?.stringValue)
                .flatMap(URL.init(string:))
            // Only a web page: the link comes from the gateway and opens on this device.
            return .billing(url: link.flatMap { ["https", "http"].contains($0.scheme) ? $0 : nil })
        }
        if [
            "model_not_found", "context_overflow", "payload_too_large", "provider_policy_blocked",
            "content_policy_blocked", "format_error", "upstream_blocked", "free_tier_model_not_free",
        ].contains(code) {
            return .model
        }
        if code == "truncated" || code == "stream_drop" || layer == "streaming" || partial { return .cutOff }
        return .other
    }

    // MARK: - What the card says and offers

    /// Failures Hermes won't retry that are on the gateway, not the model.
    private static let gatewayProblems: Set<String> = ["disk_full", "ssl_cert_verification", "interpreter_shutdown"]

    /// A limit further off than this isn't worth a timer on the device: a monthly window.
    static let longestWait: TimeInterval = 7 * 24 * 3600

    /// The button, or `nil` when nothing the app can do would help, such as a full disk on the
    /// gateway.
    public func action(now: Date = .now) -> Action? {
        switch reason {
        case .signIn(let apiKey, _): return apiKey ? .updateKey : .signInAgain
        case .billing(let url): return url.map(Action.openBilling) ?? .switchModel
        case .limit(let resetsAt):
            if let resetsAt, resetsAt > now {
                return resetsAt.timeIntervalSince(now) < Self.longestWait ? .tryAgainAt(resetsAt) : .switchModel
            }
            // Past its reset, or a burst limit that lifts in moments.
            if resetsAt != nil || code != "usage_window" { return .tryAgain }
            return .switchModel
        case .model: return .switchModel
        case .noModel: return .setUpModel
        case .cutOff, .stopped: return .carryOn
        case .other:
            // Hermes says the same request would fail the same way: another model may get past it
            // (a region, a guardrail, a data policy), but not a problem on the gateway itself.
            // A gateway too old to give a code keeps Try Again.
            guard !retryable, let code else { return .tryAgain }
            return Self.gatewayProblems.contains(code) ? nil : .switchModel
        }
    }

    /// What happened, in a sentence; `nil` when the gateway didn't say, and its own text is all
    /// there is.
    public func title(now: Date = .now) -> String? {
        let provider = provider ?? String(localized: "The model's provider")
        switch reason {
        case .signIn(let apiKey, _):
            return apiKey
                ? String(localized: "\(provider) turned down the Bot's API key.")
                : String(localized: "The Bot's sign-in to \(provider) has ended.")
        case .billing:
            return unverified
                ? String(localized: "\(provider) said no: it may be out of credit, or it refused this message.")
                : String(localized: "\(provider) is out of credit for this Bot.")
        case .limit(let resetsAt):
            if let resetsAt, resetsAt > now {
                return String(localized: "\(provider)'s limit is used up until \(Self.time(resetsAt, now: now)).")
            }
            if code == "usage_window" { return String(localized: "\(provider)'s limit is used up for now.") }
            return String(localized: "\(provider) is getting too many requests right now.")
        case .model:
            let model = model ?? String(localized: "the Bot's model")
            switch code ?? "" {
            case "model_not_found": return String(localized: "\(provider) doesn't have \(model) any more.")
            case "context_overflow", "payload_too_large":
                return String(localized: "This chat has grown too long for \(model).")
            case "provider_policy_blocked", "content_policy_blocked", "upstream_blocked":
                return String(localized: "\(provider) refused to answer this.")
            default: return String(localized: "\(model) can't answer this.")
            }
        case .noModel:
            return String(localized: "Hermes has no model it can use.")
        case .cutOff:
            return code == "truncated"
                ? String(localized: "The reply got too long and stopped partway.")
                : String(localized: "The reply stopped partway.")
        case .stopped:
            return nil
        case .other:
            switch code ?? "" {
            case "": return nil
            case "disk_full": return String(localized: "The gateway's disk is full.")
            case "timeout": return String(localized: "\(provider) took too long to answer.")
            case "overloaded", "server_error": return String(localized: "\(provider) couldn't answer just now.")
            case "ssl_cert_verification":
                return String(localized: "The gateway couldn't check \(provider)'s certificate.")
            case "region_blocked": return String(localized: "\(provider) doesn't answer from the gateway's region.")
            default:
                return code?.hasPrefix("free_tier_") == true
                    ? String(localized: "Nous's free tier couldn't answer this.")
                    : String(localized: "The reply failed.")
            }
        }
    }

    /// What to do next, when the button alone doesn't say it.
    public func hint(opensHermes: Bool) -> String? {
        switch reason {
        case .signIn(let apiKey, let keyName):
            if opensHermes { return nil }
            if apiKey, let keyName {
                return String(localized: "Replace \(keyName) in Hermes on your gateway, then try again.")
            }
            return apiKey
                ? String(localized: "Replace the key in Hermes on your gateway, then try again.")
                : String(localized: "Sign in again in Hermes on your gateway, then try again.")
        case .billing(let url):
            return url == nil ? String(localized: "Add credit with the provider, or switch to another model.") : nil
        case .noModel:
            return opensHermes ? nil : String(localized: "Sign in or add a key in Hermes, then try again.")
        case .model where code == "context_overflow" || code == "payload_too_large":
            return String(localized: "Switch to a model that takes more, or compress the chat in its profile.")
        default:
            return nil
        }
    }

    /// "15:40" today, "Mon 07:59" after.
    static func time(_ date: Date, now: Date) -> String {
        if Calendar.current.isDate(date, inSameDayAs: now) { return date.formatted(date: .omitted, time: .shortened) }
        return date.formatted(.dateTime.weekday(.abbreviated).hour().minute())
    }

    /// The line a notification shows.
    var alertText: String {
        title() ?? detail ?? String(localized: "The reply failed.")
    }
}

extension TurnFailure {
    /// Why a room member couldn't answer, from a `turn.failed` event's `reason_code` (Hermes's
    /// `bots/failure_reasons.py`), as the end of "Forge couldn't answer: …". `nil` for a code
    /// with nothing to add, which leaves Hermes's own text.
    static func roomReason(_ code: String?) -> String? {
        switch code ?? "" {
        case "provider_auth_or_access":
            String(localized: "its provider turned down its sign-in or key. Sign in again in Hermes on your gateway.")
        case "provider_quota_limit": String(localized: "its provider is out of credit or quota.")
        case "provider_rate_limit": String(localized: "its provider's limit is used up for now. Try again later.")
        case "provider_server_error": String(localized: "its provider couldn't answer just now. Try again.")
        case "context_overflow": String(localized: "the conversation has grown too long for its model.")
        case "missing_config": String(localized: "it has no model set up yet.")
        case "model_unavailable": String(localized: "its model isn't available.")
        case "runtime_offline": String(localized: "its gateway is offline.")
        case "delivery_timeout", "queued_expired": String(localized: "your message didn't reach it in time.")
        default: nil
        }
    }

    /// Whether trying a room member's turn again can help with `code` as it stands.
    static func roomRetryHelps(_ code: String?) -> Bool {
        !["provider_auth_or_access", "provider_quota_limit", "missing_config", "model_unavailable"].contains(
            code ?? "")
    }
}

extension JSONValue {
    fileprivate var numeric: Double? {
        if case .number(let value) = self { return value }
        return nil
    }
}
