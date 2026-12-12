import Foundation
import Observation

/// Connecting Telegram or WhatsApp with Hermes's own onboarding routes. Telegram: Hermes's setup
/// service makes a bot from a link you open in Telegram, and Hermes receives its token itself, so
/// the app never sees it. WhatsApp: Hermes links as a device from a code you scan in WhatsApp.
/// Connecting saves the setup and restarts Hermes, so the page asks first.
@MainActor
@Observable
public final class MessagingSetup {
    public enum Platform: String, Sendable, Identifiable {
        case telegram, whatsapp
        public var id: String { rawValue }
    }

    /// Which number Hermes answers on WhatsApp.
    public enum WhatsAppNumber: String, Sendable, CaseIterable {
        /// A number of its own: people message that number.
        case separate = "bot"
        /// Yours: you message yourself.
        case own = "self-chat"
    }

    public enum Step: Equatable {
        case starting
        /// Open `link` in Telegram, or scan `code` in WhatsApp.
        case waiting(code: String, link: URL?)
        /// The bot was made, or the phone linked. `ownerID` is the Telegram user who made it.
        case linked(name: String?, ownerID: String?)
        case connecting
        case done(MessagingRestart)
        case failed(String)
    }

    public let platform: Platform
    public let number: WhatsAppNumber
    public private(set) var step: Step = .starting

    private let call: MessagingCall
    private let pollInterval: Duration
    private let finished: @MainActor () async -> Void
    private var pairingID: String?
    private var polling: Task<Void, Never>?

    init(
        platform: Platform, number: WhatsAppNumber = .separate, call: @escaping MessagingCall,
        pollInterval: Duration = .seconds(2), finished: @escaping @MainActor () async -> Void = {}
    ) {
        self.platform = platform
        self.number = number
        self.call = call
        self.pollInterval = pollInterval
        self.finished = finished
    }

    private var base: String { "/api/messaging/\(platform.rawValue)/onboarding" }

    /// Asks Hermes for a link or code, then watches for the other side.
    public func start() async {
        stopPolling()
        step = .starting
        do {
            let body: JSONValue = platform == .telegram ? [:] : ["mode": .string(number.rawValue)]
            // WhatsApp's first setup fetches its bridge on the gateway, which can take minutes.
            let reply = try await call("POST", "\(base)/start", body, platform == .telegram ? 60 : 300)
            guard let id = reply["pairing_id"]?.stringValue else { throw GatewayError.invalidResponse }
            pairingID = id
            if read(reply) { poll() }
        } catch {
            step = .failed(Self.reason(error))
        }
    }

    /// Saves the setup, and Hermes restarts. Telegram takes the user IDs that may message the bot.
    public func connect(allowedUserIDs: [String] = []) async {
        guard case .linked = step, let pairingID else { return }
        step = .connecting
        do {
            let body: JSONValue =
                platform == .telegram
                ? ["allowed_user_ids": .array(allowedUserIDs.map(JSONValue.string))]
                : ["mode": .string(number.rawValue)]
            let reply = try await call("POST", "\(base)/\(MessagingApps.escape(pairingID))/apply", body, 120)
            self.pairingID = nil
            step = .done(MessagingRestart(reply))
            await finished()
        } catch {
            step = .failed(Self.reason(error))
        }
    }

    /// Stops watching and tells Hermes to drop the setup, unless it's done or being saved.
    public func cancel() {
        stopPolling()
        guard let pairingID, step != .connecting else { return }
        self.pairingID = nil
        let call = call
        let path = "\(base)/\(MessagingApps.escape(pairingID))"
        Task { _ = try? await call("DELETE", path, nil, 30) }
    }

    private func poll() {
        stopPolling()
        let interval = pollInterval
        polling = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: interval)
                guard let self, !Task.isCancelled, let id = self.pairingID else { return }
                do {
                    let reply = try await self.call("GET", "\(self.base)/\(MessagingApps.escape(id))", nil, 30)
                    guard !Task.isCancelled, self.read(reply) else { return }
                } catch {
                    guard !Task.isCancelled else { return }
                    self.step = .failed(Self.reason(error))
                    return
                }
            }
        }
    }

    private func stopPolling() {
        polling?.cancel()
        polling = nil
    }

    /// Shows what Hermes said. Returns whether to keep watching.
    private func read(_ reply: JSONValue) -> Bool {
        let status = reply["status"]?.stringValue ?? ""
        switch (platform, status) {
        case (.telegram, "ready"):
            let username = reply["bot_username"]?.stringValue.map { "@\($0)" }
            step = .linked(name: username, ownerID: reply["owner_user_id"]?.stringValue)
            return false
        case (.telegram, _):
            // The start reply has no status: it's the link to open.
            if case .waiting = step, status == "waiting" { return true }
            guard let link = reply["deep_link"]?.stringValue else { return status == "waiting" }
            step = .waiting(code: reply["qr_payload"]?.stringValue ?? link, link: URL(string: link))
            return true
        case (.whatsapp, "connected"):
            let name = reply["account_name"]?.stringValue ?? reply["account_phone"]?.stringValue
            step = .linked(name: name, ownerID: nil)
            return false
        case (.whatsapp, "error"), (.whatsapp, "cancelled"), (.whatsapp, "expired"):
            step = .failed(
                MessagingPlatform.firstLine(reply["error"]?.stringValue)
                    ?? String(localized: "WhatsApp didn't link. Start again."))
            return false
        case (.whatsapp, _):
            if let code = reply["qr_payload"]?.stringValue, !code.isEmpty {
                step = .waiting(code: code, link: nil)
            }
            return true
        }
    }

    /// Hermes's own sentence, when it gave one.
    static func reason(_ error: any Error) -> String {
        if case .http(_, let message?) = error as? GatewayError, !message.isEmpty { return message }
        return AppModel.describe(error)
    }
}

extension MessagingApps {
    /// A new Telegram or WhatsApp setup. Its end reloads the list.
    public func setup(_ platform: MessagingSetup.Platform, number: MessagingSetup.WhatsAppNumber = .separate)
        -> MessagingSetup
    {
        MessagingSetup(platform: platform, number: number, call: call) { [weak self] in _ = await self?.refresh() }
    }
}
