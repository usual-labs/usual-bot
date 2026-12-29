import Foundation

/// A line from the app: one thing to do. `id` comes back on its answer.
public struct Request: Decodable, Equatable, Sendable {
    public let id: Int?
    public let action: String
    public let key: String?
    public let permission: String?
    /// Why the owner is asked for: "show your chats", after "Usual Bot is trying to".
    public let reason: String?
    /// Which hearing, or which sentence said, a line is about; its events carry the same.
    public let token: Int?
    /// Whose voice: a page has one, and it's cut off as a whole.
    public let speaker: Int?
    /// A BCP 47 tag; left out, the Mac's own language.
    public let language: String?
    public let onDevice: Bool?
    /// 16 kHz mono 16-bit little-endian sound, in base64.
    public let pcm: Data?
    public let text: String?
    public let voice: String?
    public let speed: Double?
    /// The app group shared with the extensions.
    public let group: String?
    public let pids: [Int32]?

    private enum CodingKeys: String, CodingKey {
        case id
        case action = "do"
        case key, permission, reason, token, speaker, language, onDevice, pcm, text, voice, speed, group, pids
    }

    /// `nil` for a line that isn't one, which is left alone.
    public static func parse(_ line: String) -> Request? {
        try? JSONDecoder().decode(Request.self, from: Data(line.utf8))
    }
}

/// A line to the app: an answer (`id`) or something that happened (`event`). What isn't set is left out.
public struct Reply: Codable, Equatable, Sendable {
    public var id: Int?
    public var event: String?
    public var ok: Bool?
    /// Why not: `permission`, `nothing`, `refused`, `unknown`.
    public var why: String?
    public var step: String?
    public var secure: Bool?
    public var app: String?
    public var pid: Int32?
    public var window: UInt32?
    public var text: String?
    public var accessibility: Bool?
    public var inputMonitoring: Bool?
    public var optionSpaceTaken: Bool?
    /// This Mac has a login password to ask for, and whether Touch ID comes first.
    public var canAsk: Bool?
    public var touchID: Bool?
    public var milliseconds: Int?
    /// Which hearing or sentence an event is about.
    public var token: Int?
    /// macOS lets this app ask for Speech Recognition: its Info.plist says what for.
    public var hears: Bool?
    /// `undecided`, `allowed` or `denied`.
    public var speech: String?
    public var words: String?
    /// The recognizer closed an utterance, and starts its words over after it.
    public var endsUtterance: Bool?
    /// The last of its events: the hearing is over, or the sentence is said.
    public var ended: Bool?
    /// Why a hearing ended, when it failed.
    public var domain: String?
    public var code: Int?
    public var reason: String?
    /// 16-bit little-endian mono sound at `rate`, in base64.
    public var pcm: Data?
    public var rate: Int?
    public var language: String?
    public var languages: [SpeechLanguage]?
    public var voices: [SpeechVoice]?
    /// In MB, in the order asked for: what Activity Monitor's Memory column says.
    public var memory: [Int]?

    private enum CodingKeys: String, CodingKey {
        case id, event, ok, why, step, secure, app, pid, window, text, accessibility, inputMonitoring
        case optionSpaceTaken, canAsk, touchID, token, hears, speech, words, endsUtterance, ended, domain
        case code, reason, pcm, rate, language, languages, voices, memory
        case milliseconds = "ms"
    }

    public init(id: Int? = nil, event: String? = nil, ok: Bool? = nil, why: String? = nil) {
        self.id = id
        self.event = event
        self.ok = ok
        self.why = why
    }

    /// One line, with no line break inside it: JSON escapes those in text.
    public var line: String {
        guard let data = try? JSONEncoder().encode(self) else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }
}

/// Bytes from standard input, cut into lines as they come: a read can end halfway through one.
public struct LineBuffer: Sendable {
    private var rest = Data()

    public init() {}

    public mutating func add(_ data: Data) -> [String] {
        rest.append(data)
        var lines: [String] = []
        while let end = rest.firstIndex(of: 0x0A) {
            let line = String(decoding: rest[rest.startIndex..<end], as: UTF8.self)
            if !line.isEmpty { lines.append(line) }
            rest = Data(rest[rest.index(after: end)...])
        }
        return lines
    }
}
