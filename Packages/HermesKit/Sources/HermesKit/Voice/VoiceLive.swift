import Foundation

/// Whether a profile's calls can use GPT-Live, OpenAI's full-duplex voice model, which hands real
/// work to Hermes (`GET /api/audio/voice-live/status`). Nothing secret: the key stays on the gateway.
public struct VoiceLiveStatus: Decodable, Equatable, Sendable {
    /// `chained` (speech to text, a turn, text to speech), `gpt-live` or another live engine: the
    /// mode the profile's next conversation runs, `auto` resolved.
    public let mode: String
    /// GPT-Live can start: the gateway has a credential for it (a key or a sign-in).
    public let available: Bool
    /// Why not, when it can't.
    public let reason: String?
    public let model: String
    public let voice: String

    public init(mode: String, available: Bool, reason: String? = nil, model: String = "", voice: String = "") {
        self.mode = mode
        self.available = available
        self.reason = reason
        self.model = model
        self.voice = voice
    }

    private struct Engine: Decodable {
        let available: Bool
        let reason: String?
        let model: String?
        let voice: String?
    }

    private enum Keys: String, CodingKey { case mode, available, reason, model, voice, engines }

    private struct EngineKey: CodingKey {
        let stringValue: String
        var intValue: Int? { nil }
        init(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { nil }
        static let gptLive = EngineKey(stringValue: "gpt-live")
    }

    /// GPT-Live's own row in `engines` when the gateway lists them; the top level describes only
    /// the mode's engine, so a Bot in `chained` mode would read as unable to run GPT-Live. Older
    /// gateways have no `engines` and describe GPT-Live at the top level.
    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: Keys.self)
        mode = try container.decode(String.self, forKey: .mode)
        // Only GPT-Live's row, so another engine's row in a shape we don't know can't hide it.
        let engines = try? container.nestedContainer(keyedBy: EngineKey.self, forKey: .engines)
        if let live = try? engines?.decodeIfPresent(Engine.self, forKey: .gptLive) {
            available = live.available
            reason = live.reason
            model = live.model ?? ""
            voice = live.voice ?? ""
        } else {
            available = try container.decode(Bool.self, forKey: .available)
            reason = try container.decodeIfPresent(String.self, forKey: .reason)
            model = try container.decodeIfPresent(String.self, forKey: .model) ?? ""
            voice = try container.decodeIfPresent(String.self, forKey: .voice) ?? ""
        }
    }
}

/// The gateway's answer to a call's offer.
public struct VoiceLiveAnswer: Equatable, Sendable {
    /// The SDP answer for the call's peer connection.
    public let sdp: String
    /// The data channel's dialect: `nil` is the Live API, `frameless_bidi` a call opened on a
    /// ChatGPT subscription (`live-wire.js` translates).
    public let wireProtocol: String?
    /// What the voice says once the call connects (`voice.greeting`); empty for nothing.
    public let greeting: String
    /// A session the gateway opened on Nous credits, billed until `release` ends it.
    public let releaseID: String?

    public init(sdp: String, wireProtocol: String? = nil, greeting: String = "", releaseID: String? = nil) {
        self.sdp = sdp
        self.wireProtocol = wireProtocol
        self.greeting = greeting
        self.releaseID = releaseID
    }
}

/// GPT-Live sessions through the gateway: the app's WebRTC offer goes to the gateway, which opens
/// the session with its own OpenAI key or sign-in and returns the answer. Audio then flows between
/// the app and OpenAI directly; the gateway only sees the turns the voice delegates to Hermes.
@MainActor
public final class VoiceLiveService {
    private let auth: @MainActor () -> AuthSession?

    init(auth: @escaping @MainActor () -> AuthSession?) {
        self.auth = auth
    }

    public func status(profile: String) async throws -> VoiceLiveStatus {
        guard let auth = auth() else { throw GatewayError.disconnected }
        return try await auth.json(
            VoiceLiveStatus.self, path: "/api/audio/voice-live/status?profile=\(escape(profile))")
    }

    /// Exchanges the WebRTC `offer` for the session's answer. `history` seeds the voice with the
    /// chat so far (`ChatThread.liveHistory`). 45 s: above the gateway's 40 s start budget
    /// (`live_auth.STARTUP_BUDGET_S`), so a session it opens is never answered after we gave up.
    public func answer(offer: String, history: JSONValue, profile: String) async throws -> VoiceLiveAnswer {
        struct Body: Encodable, Sendable {
            let engine = "gpt-live"
            let sdp: String
            let history: JSONValue
        }
        struct Transport: Decodable { let sdp: String }
        struct Reply: Decodable {
            let transport: Transport?
            let `protocol`: String?
            let greeting: String?
            let releaseId: String?
        }
        guard let auth = auth() else { throw GatewayError.disconnected }
        let reply = try await auth.json(
            Reply.self, path: "/api/audio/voice-live/session?profile=\(escape(profile))", method: "POST",
            body: Body(sdp: offer, history: history), timeout: 45)
        guard let sdp = reply.transport?.sdp, !sdp.isEmpty else { throw GatewayError.invalidResponse }
        return VoiceLiveAnswer(
            sdp: sdp, wireProtocol: reply.protocol.flatMap { $0.isEmpty ? nil : $0 },
            greeting: reply.greeting?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "",
            releaseID: reply.releaseId.flatMap { $0.isEmpty ? nil : $0 })
    }

    /// The call hung up: the gateway ends the session it opened on Nous credits. Best effort, once:
    /// a missed release is billed until the Nous gateway's own sweep, so nothing retries it.
    public func release(_ releaseID: String, profile: String) async {
        struct Body: Encodable, Sendable {
            let engine = "gpt-live"
            let releaseId: String
        }
        struct Reply: Decodable {}
        guard let auth = auth() else { return }
        _ = try? await auth.json(
            Reply.self, path: "/api/audio/voice-live/release?profile=\(escape(profile))", method: "POST",
            body: Body(releaseId: releaseID))
    }

    private func escape(_ component: String) -> String {
        component.addingPercentEncoding(withAllowedCharacters: .urlUnreservedCharacters) ?? component
    }
}

extension ChatThread {
    /// The chat so far as GPT-Live's seed history: the latest text turns, newest last, at most 24
    /// messages and about 6,000 characters (as the official app sends).
    public func liveHistory(maxMessages: Int = 24, maxCharacters: Int = 6_000) -> JSONValue {
        var budget = maxCharacters
        var messages: [JSONValue] = []
        for item in state.items.reversed() {
            let role: String
            let text: String
            switch item.content {
            case .user(let words):
                role = "user"
                text = AttachmentRef.split(words).text
            case .assistant(let words):
                role = "assistant"
                text = words
            default:
                continue
            }
            let flat = String(text.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(1_200))
            guard !flat.isEmpty else { continue }
            guard messages.count < maxMessages, budget - flat.count >= 0 else { break }
            budget -= flat.count
            messages.insert(
                [
                    "type": "message", "role": .string(role),
                    "content": [
                        ["type": .string(role == "assistant" ? "output_text" : "input_text"), "text": .string(flat)]
                    ],
                ], at: 0)
        }
        return .array(messages)
    }

    /// Something the voice handed to Hermes: sent as your message with the recent spoken exchange
    /// (`voice_context`, for the model only) on the `voice-live` surface, so Hermes answers for
    /// speaking. A reply still running is stopped first: the newest request wins.
    public func delegate(_ prompt: String, spokenContext: String) async {
        let prompt = prompt.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty, canSend else { return }
        if state.isRunning {
            stop()
            for _ in 0..<50 where state.isRunning { try? await Task.sleep(for: .milliseconds(100)) }
        }
        guard let sessionID, let channel = channel() else { return }
        state.sendLocally(prompt)
        await submit(
            prompt, sessionID: sessionID, channel: channel,
            extra: ["surface": "voice-live", "voice_context": .string(String(spokenContext.suffix(6_000)))])
    }
}
