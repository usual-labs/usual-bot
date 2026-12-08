import Foundation

/// A Grok Bot export read on the device, for the preview before anything is sent. It follows the
/// importer's reader (`parse_export` in `agent-importers/grok_bot.py`) closely enough to count what
/// will come over and to refuse what the importer refuses; the importer itself does the import.
public enum GrokBotExport {
    /// One exported Bot, as the preview counts it.
    public struct Bot: Equatable, Sendable {
        public var name: String
        /// The file it came from.
        public var file: String
        /// What it remembers about the work and the facts it knows about you.
        public var notes: Int
        public var skills: Int
        /// Routines on a schedule: these become paused routines.
        public var routines: Int
        /// Routines on an event (Slack, GitHub, email…), by trigger: the importer saves them as notes.
        public var eventTriggers: [String]
        /// Apps without a remote MCP address: their sign-ins stay in Grok Bot.
        public var signIns: [String]
    }

    /// Why a file can't come over.
    public enum Problem: Error, Equatable, Sendable {
        case notAnExport
        case cutOff
        /// The importer refuses an export with credential-looking keys (`_secret_keys`).
        case credentials([String])
        case unsupportedVersion

        public var text: String {
            switch self {
            case .notAnExport: String(localized: "This isn't a Grok Bot export. Add the file the Bot wrote.")
            case .cutOff: String(localized: "This looks cut off. Ask the Bot to send the rest.")
            case .credentials(let keys):
                String(
                    localized:
                        "Hermes won't take this: it has keys or passwords in it (\(keys.prefix(3).joined(separator: ", "))). Ask the Bot to export again without them."
                )
            case .unsupportedVersion: String(localized: "This export is a newer kind Hermes can't read yet.")
            }
        }
    }

    /// The Bots in one file, or why it can't come over.
    public static func read(_ data: Data, file: String) -> Result<[Bot], Problem> {
        let text = String(decoding: data, as: UTF8.self)
        let blocks = fencedBlocks(in: text)
        var candidates = blocks.isEmpty ? [text.trimmingCharacters(in: .whitespacesAndNewlines)] : blocks
        if blocks.isEmpty, let open = text.firstIndex(of: "{"), let close = text.lastIndex(of: "}"), open < close {
            candidates.append(String(text[open...close]))
        }
        var documents: [[String: Any]] = []
        for candidate in candidates {
            if let document = document(candidate, bareOK: blocks.isEmpty) { documents.append(document) }
        }
        if !blocks.isEmpty, documents.isEmpty,
            let document = document(text.trimmingCharacters(in: .whitespacesAndNewlines), bareOK: false)
        {
            documents.append(document)
        }
        guard !documents.isEmpty else {
            let opens = text.filter { $0 == "{" }.count
            return .failure(opens > text.filter { $0 == "}" }.count ? .cutOff : .notAnExport)
        }
        var bots: [[String: Any]] = []
        for document in documents {
            if (document["version"] as? Int ?? 1) != 1 { return .failure(.unsupportedVersion) }
            let keys = secretKeys(in: document)
            if !keys.isEmpty { return .failure(.credentials(keys)) }
            guard let listed = document["bots"] as? [[String: Any]], !listed.isEmpty,
                listed.allSatisfy({ !name(of: $0).isEmpty })
            else { return .failure(.notAnExport) }
            bots += listed
        }
        return .success(merged(bots).map { summary(of: $0, file: file) })
    }

    // MARK: - Reading

    /// Every ```json block's text, as a pasted reply holds them.
    private static func fencedBlocks(in text: String) -> [String] {
        text.matches(of: /```(?:json)?[ \t]*\n((?:.|\n)*?)\n```/).map { String($0.output.1) }
    }

    /// `candidate` as an export: the export's own shape, or, for a file that is only JSON, a bare
    /// list of Bots or one Bot. Curly quotes and trailing commas, which chat apps and phones add,
    /// are repaired only once a strict read fails.
    private static func document(_ candidate: String, bareOK: Bool) -> [String: Any]? {
        let attempts = [
            candidate, withoutTrailingCommas(candidate),
            withoutTrailingCommas(
                candidate.replacingOccurrences(of: "\u{201C}", with: "\"")
                    .replacingOccurrences(of: "\u{201D}", with: "\"")
                    .replacingOccurrences(of: "\u{2018}", with: "'")
                    .replacingOccurrences(of: "\u{2019}", with: "'")),
        ]
        for attempt in attempts {
            guard let data = attempt.data(using: .utf8),
                let parsed = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
            else { continue }
            if let object = parsed as? [String: Any],
                object["format"] as? String == "grok-bot-export" || object["bots"] != nil
            {
                return object
            }
            guard bareOK else { continue }
            if let list = parsed as? [[String: Any]], !list.isEmpty, list.allSatisfy({ $0["name"] != nil }) {
                return ["format": "grok-bot-export", "version": 1, "bots": list]
            }
            if let object = parsed as? [String: Any], object["name"] != nil,
                !Set(object.keys).isDisjoint(with: ["instructions"] + listKeys)
            {
                return ["format": "grok-bot-export", "version": 1, "bots": [object]]
            }
        }
        return nil
    }

    /// `text` without commas just before a `}` or `]`, outside strings.
    static func withoutTrailingCommas(_ text: String) -> String {
        var out = ""
        var inString = false
        var escaped = false
        let characters = Array(text)
        for (index, character) in characters.enumerated() {
            if inString {
                if escaped {
                    escaped = false
                } else if character == "\\" {
                    escaped = true
                } else if character == "\"" {
                    inString = false
                }
            } else if character == "\"" {
                inString = true
            } else if character == ",",
                characters[(index + 1)...].first(where: { !$0.isWhitespace }).map({ $0 == "}" || $0 == "]" }) == true
            {
                continue
            }
            out.append(character)
        }
        return out
    }

    // MARK: - Checking

    /// Whether `key` is a credential-looking name: the importer's `_SECRET_KEY_RE` (`importer.py`),
    /// or any "password".
    static func isSecret(_ key: String) -> Bool {
        let named = /(?:^|_)(?:API[_-]?KEY|APIKEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?|AUTH)(?:_|$)/
        let more = /(?:^|_)(?:PRIVATE[_-]?KEY|ACCESS[_-]?KEY)(?:_|$)|KEY$/
        let upper = key.uppercased()
        return upper.contains(named) || upper.contains(more) || upper.contains("PASSWORD")
    }

    /// Dotted paths of credential-looking keys anywhere in `value`.
    static func secretKeys(in value: Any, path: String = "") -> [String] {
        var found: [String] = []
        if let object = value as? [String: Any] {
            for key in object.keys.sorted() {
                let here = path.isEmpty ? key : path + "." + key
                if isSecret(key) { found.append(here) }
                found += secretKeys(in: object[key] as Any, path: here)
            }
        } else if let list = value as? [Any] {
            for (index, child) in list.enumerated() { found += secretKeys(in: child, path: "\(path)[\(index)]") }
        }
        return found
    }

    // MARK: - Counting

    private static let listKeys = ["routines", "skills", "apps", "memories", "user_facts"]
    /// Triggers the importer treats as a schedule (`_SCHEDULE_TRIGGERS`).
    private static let scheduleTriggers: Set<String> = ["schedule", "scheduled", "time", "cron", "interval"]

    private static func name(of bot: [String: Any]) -> String {
        "\(bot["name"] ?? "")".trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// One Bot per name, any case, lists joined without exact repeats: a split export, or one
    /// exported twice, counts each thing once (`merge_bots`).
    static func merged(_ bots: [[String: Any]]) -> [[String: Any]] {
        var order: [String] = []
        var byName: [String: [String: Any]] = [:]
        for bot in bots {
            let key = name(of: bot).lowercased()
            if byName[key] == nil { order.append(key) }
            var into = byName[key] ?? [:]
            for (field, value) in bot {
                if listKeys.contains(field), let incoming = value as? [Any] {
                    into[field] = union(into[field] as? [Any] ?? [], incoming)
                } else if !isEmpty(value) || into[field] == nil {
                    into[field] = value
                }
            }
            byName[key] = into
        }
        return order.compactMap { byName[$0] }
    }

    private static func union(_ current: [Any], _ incoming: [Any]) -> [Any] {
        func identity(_ item: Any) -> String {
            if let text = item as? String { return text.trimmingCharacters(in: .whitespacesAndNewlines) }
            let data = try? JSONSerialization.data(withJSONObject: item, options: [.sortedKeys, .fragmentsAllowed])
            return data.map { String(decoding: $0, as: UTF8.self) } ?? "\(item)"
        }
        var seen = Set(current.map(identity))
        var out = current
        for item in incoming where seen.insert(identity(item)).inserted { out.append(item) }
        return out
    }

    private static func isEmpty(_ value: Any) -> Bool {
        if value is NSNull { return true }
        if let text = value as? String { return text.isEmpty }
        if let list = value as? [Any] { return list.isEmpty }
        if let object = value as? [String: Any] { return object.isEmpty }
        return false
    }

    private static func summary(of bot: [String: Any], file: String) -> Bot {
        func strings(_ key: String) -> Int {
            (bot[key] as? [Any] ?? []).filter { !"\($0)".trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }.count
        }
        func objects(_ key: String) -> [[String: Any]] { bot[key] as? [[String: Any]] ?? [] }
        var routines = 0
        var events: [String] = []
        for routine in objects("routines") {
            let trigger = "\(routine["trigger"] ?? "")".trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if trigger.isEmpty || scheduleTriggers.contains(trigger) {
                routines += 1
            } else {
                events.append(triggerName(trigger))
            }
        }
        let signIns = objects("apps").filter {
            "\($0["mcp_url"] ?? "")".trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }.map { "\($0["name"] ?? "")".trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        return Bot(
            name: name(of: bot), file: file, notes: strings("memories") + strings("user_facts"),
            skills: objects("skills").count, routines: routines, eventTriggers: events, signIns: signIns)
    }

    /// A trigger as people write it: `github` → GitHub.
    static func triggerName(_ trigger: String) -> String {
        switch trigger {
        case "github": "GitHub"
        case "pagerduty": "PagerDuty"
        case "email": String(localized: "email")
        case "webhook": String(localized: "webhook")
        case "other": String(localized: "other")
        default: trigger.prefix(1).uppercased() + trigger.dropFirst()
        }
    }
}

/// What a set of export files would bring over, added up for the preview.
public struct GrokBotPreview: Equatable, Sendable {
    public let bots: [GrokBotExport.Bot]

    public init(_ bots: [GrokBotExport.Bot]) {
        // The same Bot in two files comes over once, as the importer merges it.
        var seen: Set<String> = []
        self.bots = bots.filter { seen.insert($0.name.lowercased()).inserted }
    }

    public var names: [String] { bots.map(\.name) }
    public var notes: Int { bots.map(\.notes).reduce(0, +) }
    public var skills: Int { bots.map(\.skills).reduce(0, +) }
    public var routines: Int { bots.map(\.routines).reduce(0, +) }

    /// Each kind of event trigger once, in the order met.
    public var eventTriggers: [String] {
        var seen: Set<String> = []
        return bots.flatMap(\.eventTriggers).filter { seen.insert($0).inserted }
    }

    public var signIns: [String] {
        var seen: Set<String> = []
        return bots.flatMap(\.signIns).filter { seen.insert($0).inserted }
    }

    /// What won't come over, one line each, for Ask Hermes: event routines and app sign-ins.
    public var leftBehind: [String] {
        bots.flatMap { bot in
            bot.eventTriggers.map { String(localized: "\(bot.name)'s \($0) trigger") }
                + bot.signIns.map { String(localized: "\(bot.name)'s sign-in to \($0)") }
        }
    }

    /// Under "Event routines and sign-ins": "Slack and GitHub triggers, keys".
    public var leftBehindSummary: String {
        let line = missingLine
        return line.isEmpty ? String(localized: "Keys") : line + ", " + String(localized: "keys")
    }

    /// What couldn't come over, short: "Slack and GitHub triggers, Gmail". Empty when nothing.
    public var missingLine: String {
        var parts: [String] = []
        let triggers = eventTriggers
        if triggers.count == 1 {
            parts.append(String(localized: "\(triggers[0]) trigger"))
        } else if triggers.count > 1 {
            parts.append(String(localized: "\(BringOverNames.list(triggers)) triggers"))
        }
        if !signIns.isEmpty { parts.append(BringOverNames.list(signIns)) }
        let text = parts.joined(separator: ", ")
        return text.prefix(1).uppercased() + text.dropFirst()
    }
}
