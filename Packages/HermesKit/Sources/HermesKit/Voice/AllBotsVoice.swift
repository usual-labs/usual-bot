import Foundation
import Observation

/// Every Bot's gateway voice and speech-to-text, read and written one profile at a time through
/// `/api/config`. Settings › Voice shows one choice for all of them. The app never calls
/// `/api/audio/voice-config`, which returns provider keys, and never writes `voice.voice_chat_mode`
/// or `voice.gpt_live.voice`.
@MainActor
@Observable
public final class AllBotsVoice {
    public struct Bot: Equatable, Sendable, Identifiable {
        public var id: String { profile }
        public let profile: String
        public let name: String

        public init(profile: String, name: String) {
            self.profile = profile
            self.name = name
        }
    }

    /// The gateway voice a Bot speaks with, after absent keys take Hermes's defaults.
    public struct Spoken: Equatable, Sendable, Hashable {
        public var provider: String
        public var voice: String

        public init(provider: String, voice: String) {
            self.provider = provider
            self.voice = voice
        }
    }

    /// A Bot's `stt.provider`. Unset is Automatic: Nous if signed in, else local Whisper.
    public enum Dictation: Equatable, Sendable, Hashable {
        case automatic
        case provider(String)
    }

    public struct Failure: Equatable, Sendable, Identifiable {
        public var id: String { bot.profile }
        public let bot: Bot
        public let line: String
    }

    public struct WriteResult: Equatable, Sendable {
        public var succeeded: Int
        public var attempted: Int
        public var failures: [Failure]
        public var summary: String { "Set for \(succeeded) of \(attempted) Bots." }
    }

    public private(set) var spoken: Spoken?
    public private(set) var dictation: Dictation?
    public private(set) var voiceDiffers: [Bot] = []
    public private(set) var dictationDiffers: [Bot] = []
    /// Bots whose config couldn't be read. Unknown, not different.
    public private(set) var unread: [Bot] = []
    /// `current` of `total` while a write is under way.
    public private(set) var writing: (current: Int, total: Int)?
    public private(set) var lastWrite: WriteResult?
    public private(set) var unavailableReason: String?

    var auth: @MainActor () -> AuthSession?
    var isOnline: @MainActor () -> Bool
    var isDemo = false
    /// Demo and stills: writes stay in memory, as `AlwaysAllowList.showDemo` does.
    var demoConfigs: [String: Config] = [:]
    var demoRefuse: Set<String> = []
    /// Stills: pause after this many writes so "Setting for 4 of 12 Bots" can be captured.
    var demoHoldAfter: Int?
    var demoHold: CheckedContinuation<Void, Never>?

    private var bots: [Bot] = []
    private var mainProfile = "default"
    private var known: [String: Reading] = [:]
    private var refreshing = false
    private var lastVoiceWrite: String?
    private var lastDictationWrite: String?
    private var retryKind: Retry?

    private enum Retry { case voice(String), dictation(String), shared(Bot) }

    struct Config: Equatable {
        var provider: String?
        var voices: [String: String]
        var stt: String?
    }

    private struct Reading {
        var spoken: Spoken
        var dictation: Dictation
        var voices: [String: String]
    }

    init(auth: @escaping @MainActor () -> AuthSession?, isOnline: @escaping @MainActor () -> Bool) {
        self.auth = auth
        self.isOnline = isOnline
    }

    func bind(auth: @escaping @MainActor () -> AuthSession?, isOnline: @escaping @MainActor () -> Bool) {
        self.auth = auth
        self.isOnline = isOnline
    }

    public var offersAutomaticDictation: Bool {
        unread.isEmpty && !known.isEmpty && known.values.allSatisfy { $0.dictation == .automatic }
    }

    public var voiceChoices: [String] {
        Self.voices(
            for: spoken?.provider ?? "edge",
            extras: known.values.flatMap { Array($0.voices.values) + [$0.spoken.voice] })
    }

    public func setBots(_ bots: [Bot], main: String) {
        self.bots = bots
        self.mainProfile = main
        recompute()
    }

    /// Reloads every Bot's file. A Bot that appears here is read, never written: the app writes
    /// to the gateway only on a choice.
    public func refresh() async {
        unavailableReason = nil
        if isDemo {
            applyDemo()
            return
        }
        guard isOnline() else {
            unavailableReason = String(localized: "Offline. Change voices when the gateway is back.")
            return
        }
        guard !refreshing, let auth = auth() else { return }
        refreshing = true
        defer { refreshing = false }
        var next: [String: Reading] = [:]
        var failed: [Bot] = []
        for bot in bots {
            do {
                next[bot.profile] = try await read(bot.profile, auth)
            } catch {
                failed.append(bot)
            }
        }
        known = next
        unread = failed
        recompute()
    }

    public func setVoice(_ voice: String) async {
        lastVoiceWrite = voice
        await writeVoice(voice, only: nil)
    }

    public func useVoiceForAll() async {
        guard let voice = spoken?.voice else { return }
        await setVoice(voice)
    }

    public func setDictationProvider(_ provider: String) async {
        lastDictationWrite = provider
        await writeDictation(provider, only: nil)
    }

    public func useDictationForAll() async {
        guard case .provider(let provider) = dictation else { return }
        await setDictationProvider(provider)
    }

    /// On-device dictation is a device choice. Nothing is written.
    public func noteOnDeviceDictation() {}

    /// Automatic can't be written back once a provider is set, so choosing it writes nothing.
    public func noteAutomaticDictation() {}

    public func tryAgain() async {
        switch retryKind {
        case .voice(let voice):
            await writeVoice(voice, only: Set(lastWrite?.failures.map(\.bot.profile) ?? []))
        case .dictation(let provider):
            await writeDictation(provider, only: Set(lastWrite?.failures.map(\.bot.profile) ?? []))
        case .shared(let bot):
            await applyShared(to: bot)
        case nil:
            break
        }
    }

    /// A Bot made in the app gets the shared voice, and `stt.provider` when it isn't Automatic.
    /// A failure doesn't undo the Bot: it shows in the differs line.
    public func applyShared(to bot: Bot) async {
        if !bots.contains(bot) { bots.append(bot) }
        guard let spoken else { return }
        var config: [String: JSONValue] = [
            "tts": ttsWrite(provider: spoken.provider, voice: spoken.voice)
        ]
        if case .provider(let provider) = dictation {
            config["stt"] = ["provider": .string(provider)]
        }
        let ok = await put(bot, config: .object(config))
        if ok {
            known[bot.profile] = Reading(
                spoken: spoken, dictation: dictation ?? .automatic, voices: [spoken.provider: spoken.voice])
            if isDemo {
                demoConfigs[bot.profile] = Config(
                    provider: spoken.provider, voices: [spoken.provider: spoken.voice], stt: dictationProvider)
            }
            lastWrite = nil
            retryKind = nil
        } else {
            retryKind = .shared(bot)
        }
        recompute()
    }

    public func clear() {
        bots = []
        known = [:]
        demoConfigs = [:]
        spoken = nil
        dictation = nil
        voiceDiffers = []
        dictationDiffers = []
        unread = []
        writing = nil
        lastWrite = nil
        unavailableReason = nil
    }

    /// Names at most three Bots, then "and N more". Never an ellipsis.
    public nonisolated static func named(_ bots: [Bot]) -> String {
        let names = bots.map(\.name)
        switch names.count {
        case 0: return ""
        case 1: return names[0]
        case 2: return "\(names[0]) and \(names[1])"
        case 3: return "\(names[0]), \(names[1]) and \(names[2])"
        default:
            return "\(names[0]), \(names[1]) and \(names[2]) and \(names.count - 3) more"
        }
    }

    public static func displayVoice(_ voice: String) -> String {
        if voice.hasSuffix("Neural"), let last = voice.split(separator: "-").last, last.hasSuffix("Neural") {
            return String(last.dropLast(6))
        }
        if voice == "pNInz6obpgDQGcFmaJgB" { return "Adam" }
        return voice.isEmpty ? String(localized: "Default") : voice
    }

    public static func displayProvider(_ provider: String) -> String {
        switch provider {
        case "local": String(localized: "Local")
        case "groq": "Groq"
        case "openai": "OpenAI"
        case "mistral": "Mistral"
        case "xai": "xAI"
        case "elevenlabs": "ElevenLabs"
        case "deepinfra": "DeepInfra"
        case "gemini": "Gemini"
        default: provider
        }
    }

    /// Hermes `web_server_config.py` `stt.provider`.
    public static let dictationProviders = [
        "local", "groq", "openai", "mistral", "xai", "elevenlabs", "deepinfra", "gemini",
    ]

    private var dictationProvider: String? {
        if case .provider(let provider) = dictation { return provider }
        return nil
    }

    private func writeVoice(_ voice: String, only: Set<String>?) async {
        guard let spoken else { return }
        let target = Spoken(provider: spoken.provider, voice: voice)
        let targets = bots.filter { bot in
            if let only, !only.contains(bot.profile) { return false }
            guard let reading = known[bot.profile] else { return only != nil }
            return reading.spoken != target
        }
        retryKind = .voice(voice)
        await write(targets, kind: .voice(voice)) { _ in
            ["tts": self.ttsWrite(provider: target.provider, voice: target.voice)]
        } apply: { reading in
            var reading = reading ?? Reading(spoken: target, dictation: .automatic, voices: [:])
            reading.spoken = target
            reading.voices[target.provider] = target.voice
            return reading
        }
    }

    private func writeDictation(_ provider: String, only: Set<String>?) async {
        let target = Dictation.provider(provider)
        let targets = bots.filter { bot in
            if let only, !only.contains(bot.profile) { return false }
            guard let reading = known[bot.profile] else { return only != nil }
            return reading.dictation != target
        }
        retryKind = .dictation(provider)
        await write(targets, kind: .dictation(provider)) { _ in
            ["stt": ["provider": .string(provider)]]
        } apply: { reading in
            var reading =
                reading
                ?? Reading(
                    spoken: Spoken(provider: "edge", voice: "en-US-AriaNeural"), dictation: target, voices: [:])
            reading.dictation = target
            return reading
        }
    }

    private func write(
        _ targets: [Bot], kind: Retry, config: (Bot) -> [String: JSONValue],
        apply: (Reading?) -> Reading
    ) async {
        lastWrite = nil
        guard !targets.isEmpty else {
            retryKind = nil
            return
        }
        if isDemo {
            await writeDemo(targets, apply: apply)
            return
        }
        guard isOnline() else {
            unavailableReason = String(localized: "Offline. Change voices when the gateway is back.")
            return
        }
        guard auth() != nil else {
            unavailableReason = String(localized: "Offline. Change voices when the gateway is back.")
            return
        }
        var failures: [Failure] = []
        var succeeded = 0
        for (index, bot) in targets.enumerated() {
            writing = (index + 1, targets.count)
            if await put(bot, config: .object(config(bot))) {
                succeeded += 1
                known[bot.profile] = apply(known[bot.profile])
            } else {
                failures.append(Failure(bot: bot, line: lastFailureLine ?? fallback(bot)))
            }
        }
        writing = nil
        recompute()
        if failures.isEmpty {
            lastWrite = nil
            retryKind = nil
        } else {
            lastWrite = WriteResult(succeeded: succeeded, attempted: targets.count, failures: failures)
            retryKind = kind
        }
    }

    private var lastFailureLine: String?

    private func fallback(_ bot: Bot) -> String {
        String(localized: "\(bot.name) didn't change.")
    }

    private func put(_ bot: Bot, config: JSONValue) async -> Bool {
        lastFailureLine = nil
        if isDemo {
            if demoRefuse.contains(bot.profile) {
                lastFailureLine = String(
                    localized: "\(bot.name) didn't change: its settings are managed on the gateway.")
                return false
            }
            return true
        }
        guard let auth = auth() else { return false }
        struct Update: Encodable, Sendable {
            let config: JSONValue
            let profile: String
        }
        struct Reply: Decodable, Sendable {}
        do {
            _ = try await auth.json(
                Reply.self, path: "/api/config?profile=\(MCPServerList.escape(bot.profile))", method: "PUT",
                body: Update(config: config, profile: bot.profile))
            return true
        } catch GatewayError.http(status: 409, _) {
            lastFailureLine = String(localized: "\(bot.name) didn't change: its settings are managed on the gateway.")
            return false
        } catch {
            lastFailureLine = String(localized: "\(bot.name) didn't change: \(AppModel.describe(error))")
            return false
        }
    }

    private func read(_ profile: String, _ auth: AuthSession) async throws -> Reading {
        let config = try await auth.json(
            JSONValue.self, path: "/api/config?profile=\(MCPServerList.escape(profile))&include_defaults=false")
        let parsed = Self.parse(config)
        return Reading(
            spoken: Self.spoken(from: parsed), dictation: Self.dictation(from: parsed), voices: parsed.voices)
    }

    private func recompute() {
        let readings = bots.compactMap { bot -> (Bot, Reading)? in
            known[bot.profile].map { (bot, $0) }
        }
        spoken = Self.shared(readings.map { ($0.0, $0.1.spoken) }, main: mainProfile)
        dictation = Self.sharedDictation(readings.map { ($0.0, $0.1.dictation) }, main: mainProfile)
        if let spoken {
            voiceDiffers = readings.filter { $0.1.spoken != spoken }.map(\.0)
        } else {
            voiceDiffers = []
        }
        if let dictation {
            dictationDiffers = readings.filter { $0.1.dictation != dictation }.map(\.0)
        } else {
            dictationDiffers = []
        }
    }

    private func applyDemo() {
        known = [:]
        unread = []
        for bot in bots {
            let config = demoConfigs[bot.profile] ?? Config(provider: nil, voices: [:], stt: nil)
            known[bot.profile] = Reading(
                spoken: Self.spoken(from: config), dictation: Self.dictation(from: config), voices: config.voices)
        }
        recompute()
    }

    private func writeDemo(_ targets: [Bot], apply: (Reading?) -> Reading) async {
        var failures: [Failure] = []
        var succeeded = 0
        for (index, bot) in targets.enumerated() {
            writing = (index + 1, targets.count)
            if let hold = demoHoldAfter, index + 1 == hold {
                await withCheckedContinuation { demoHold = $0 }
            }
            if demoRefuse.contains(bot.profile) {
                failures.append(
                    Failure(
                        bot: bot,
                        line: String(localized: "\(bot.name) didn't change: its settings are managed on the gateway.")))
            } else {
                succeeded += 1
                let reading = apply(known[bot.profile])
                known[bot.profile] = reading
                demoConfigs[bot.profile] = Config(
                    provider: reading.spoken.provider,
                    voices: reading.voices.merging([reading.spoken.provider: reading.spoken.voice]) { _, new in new },
                    stt: {
                        if case .provider(let provider) = reading.dictation { return provider }
                        return nil
                    }())
            }
        }
        writing = nil
        recompute()
        if failures.isEmpty {
            lastWrite = nil
            retryKind = nil
        } else {
            lastWrite = WriteResult(succeeded: succeeded, attempted: targets.count, failures: failures)
        }
    }

    /// Lets a stills launch go on after the held write.
    public func releaseDemoHold() {
        demoHold?.resume()
        demoHold = nil
        demoHoldAfter = nil
    }
}

extension AllBotsVoice {
    /// JSONEncoder's snake case would turn `voice_id` into the same key; building JSONValue keeps
    /// the provider's own key as Hermes stores it.
    fileprivate func ttsWrite(provider: String, voice: String) -> JSONValue {
        [
            "provider": .string(provider),
            provider: [Self.voiceField(provider): .string(voice)],
        ]
    }
}
