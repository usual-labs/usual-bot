import Foundation

/// A line from the app: one thing to do. `id` comes back on its answer.
public struct Request: Decodable, Equatable, Sendable {
    public let id: Int?
    public let action: String
    public let key: String?
    public let permission: String?
    /// Why the owner is asked for: "show your chats", after "Usual Bot is trying to".
    public let reason: String?

    private enum CodingKeys: String, CodingKey {
        case id
        case action = "do"
        case key, permission, reason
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

    private enum CodingKeys: String, CodingKey {
        case id, event, ok, why, step, secure, app, pid, window, text, accessibility, inputMonitoring
        case optionSpaceTaken, canAsk, touchID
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
