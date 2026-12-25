import Foundation

extension AllBotsVoice {
    /// Hermes `config_defaults.py`: absent `tts.provider` is Edge, and each provider's absent voice
    /// is that provider's default. Unset `stt.provider` is Automatic.
    nonisolated static func parse(_ config: JSONValue) -> Config {
        let tts = config["tts"]
        let provider = tts?["provider"]?.stringValue.flatMap(Self.nonBlank)
        var voices: [String: String] = [:]
        if let tts, case .object(let object) = tts {
            for (name, value) in object where name != "provider" && name != "keep_warm_seconds" && name != "streaming" {
                if let voice = value[voiceField(name)]?.stringValue {
                    voices[name] = voice
                }
            }
        }
        let stt = config["stt"]?["provider"]?.stringValue.flatMap(Self.nonBlank)
        return Config(provider: provider, voices: voices, stt: stt)
    }

    nonisolated static func spoken(from config: Config) -> Spoken {
        let provider = config.provider ?? "edge"
        let voice = config.voices[provider] ?? defaultVoice(provider)
        return Spoken(provider: provider, voice: voice)
    }

    nonisolated static func dictation(from config: Config) -> Dictation {
        if let provider = config.stt { return .provider(provider) }
        return .automatic
    }

    nonisolated static func voiceField(_ provider: String) -> String {
        ["elevenlabs", "xai", "mistral", "minimax"].contains(provider) ? "voice_id" : "voice"
    }

    nonisolated static func defaultVoice(_ provider: String) -> String {
        switch provider {
        case "edge": "en-US-AriaNeural"
        case "elevenlabs": "pNInz6obpgDQGcFmaJgB"
        case "openai": ""
        case "gemini": "Kore"
        case "xai": "eve"
        case "mistral": "c69964a6-ab8b-4f8a-9465-ec0925096ec8"
        case "minimax": "English_expressive_narrator"
        case "kittentts": "Jasper"
        case "piper": "en_US-lessac-medium"
        case "deepinfra": "default"
        default: ""
        }
    }

    /// Voices named in Hermes's own comments, plus any a Bot already has.
    nonisolated static func voices(for provider: String, extras: [String]) -> [String] {
        var list: [String]
        switch provider {
        case "edge":
            list = [
                "en-US-AriaNeural", "en-US-JennyNeural", "en-US-AndrewNeural", "en-US-BrianNeural",
                "en-GB-SoniaNeural",
            ]
        case "openai":
            list = [
                "alloy", "ash", "ballad", "cedar", "coral", "echo", "fable", "marin", "nova", "onyx", "sage",
                "shimmer", "verse",
            ]
        case "gemini":
            // The defaults file names Kore; Hermes's TTS notes add these.
            list = ["Kore", "Puck", "Charon", "Fenrir", "Aoede", "Zephyr"]
        case "xai":
            list = ["eve"]
        default:
            list = []
        }
        for extra in extras where !extra.isEmpty && !list.contains(extra) { list.append(extra) }
        if list.isEmpty, let fallback = extras.first(where: { !$0.isEmpty }) { list = [fallback] }
        if list.isEmpty { list = [defaultVoice(provider)].filter { !$0.isEmpty } }
        return list
    }

    nonisolated static func shared(_ values: [(Bot, Spoken)], main: String) -> Spoken? {
        sharedValue(values, main: main)
    }

    nonisolated static func sharedDictation(_ values: [(Bot, Dictation)], main: String) -> Dictation? {
        sharedValue(values, main: main)
    }

    private nonisolated static func sharedValue<T: Equatable>(_ values: [(Bot, T)], main: String) -> T? {
        guard !values.isEmpty else { return nil }
        var counts: [Int] = []
        var unique: [T] = []
        for (_, value) in values {
            if let index = unique.firstIndex(of: value) {
                counts[index] += 1
            } else {
                unique.append(value)
                counts.append(1)
            }
        }
        let best = counts.max() ?? 0
        let tied = zip(unique, counts).filter { $0.1 == best }.map(\.0)
        if tied.count == 1 { return tied[0] }
        return values.first { $0.0.profile == main }?.1 ?? tied[0]
    }

    private nonisolated static func nonBlank(_ value: String) -> String? {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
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
}
