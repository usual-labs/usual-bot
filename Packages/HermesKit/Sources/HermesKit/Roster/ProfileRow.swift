import Foundation

/// One row of `profiles.list`: a Hermes profile plus its "Bot Chat" summary.
/// Decoding is lenient field by field, so one odd value never empties the whole roster.
struct ProfileRow: Decodable, Sendable {
    let name: String
    let displayName: String?
    let description: String?
    let model: String?
    let provider: String?
    let skillCount: Int?
    let bot: BotMeta?
    /// The pause Usual Bot keeps for this Bot in `ui_meta['usual-bot']` (`BotPauseCopy`).
    let pause: BotPauseCopy?
    /// The revision of each `ui_meta` namespace; `hermes-bots` is the Bot Mode settings.
    let uiMetaRevisions: [String: Int]?
    /// Whether the profile has an `avatar` asset (read with `profiles.get_asset`).
    let hasAvatar: Bool?
    let canonicalSession: SessionSummary?
    /// The names this profile had before `hermes profile rename` (or the dashboard) renamed it.
    let previousNames: [String]

    /// Hidden from the sidebar, here or in the official app. Hermes keeps it in `profile.yaml`,
    /// where the push plugin reads it too.
    var isHidden: Bool { bot?.hidden == true }

    /// The desktop's per-bot presentation settings, stored in `profile.yaml` under
    /// `ui_meta['hermes-bots']`.
    struct BotMeta: Decodable, Sendable {
        let title: String?
        let color: String?
        let hidden: Bool?
        let pinned: Bool?
        /// `photo` for an uploaded or generated picture, `shape` for one of the app's drawn faces.
        let imageKind: String?
        /// The sidebar section this Bot is filed under. The name rides along so another client that
        /// has never seen the section can rebuild it.
        let sectionId: String?
        let sectionName: String?

        init(from decoder: any Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            title = try? container.decodeIfPresent(String.self, forKey: .title)
            color = try? container.decodeIfPresent(String.self, forKey: .color)
            hidden = try? container.decodeIfPresent(Bool.self, forKey: .hidden)
            pinned = try? container.decodeIfPresent(Bool.self, forKey: .pinned)
            imageKind = try? container.decodeIfPresent(String.self, forKey: .imageKind)
            sectionId = try? container.decodeIfPresent(String.self, forKey: .sectionId)
            sectionName = try? container.decodeIfPresent(String.self, forKey: .sectionName)
        }

        private enum CodingKeys: String, CodingKey {
            case title, color, hidden, pinned, imageKind, sectionId, sectionName
        }
    }

    /// The profile's one long-lived conversation, titled exactly "Bot Chat".
    struct SessionSummary: Decodable, Sendable {
        let id: String
        let resolvedId: String?
        let preview: String?
        /// Unix seconds.
        let lastActive: Double?
        let messageCount: Int?

        init(from decoder: any Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            id = try container.decode(String.self, forKey: .id)
            resolvedId = try? container.decodeIfPresent(String.self, forKey: .resolvedId)
            preview = try? container.decodeIfPresent(String.self, forKey: .preview)
            lastActive = try? container.decodeIfPresent(Double.self, forKey: .lastActive)
            messageCount = try? container.decodeIfPresent(Int.self, forKey: .messageCount)
        }

        private enum CodingKeys: String, CodingKey { case id, resolvedId, preview, lastActive, messageCount }
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        name = try container.decode(String.self, forKey: .name)
        displayName = try? container.decodeIfPresent(String.self, forKey: .displayName)
        description = try? container.decodeIfPresent(String.self, forKey: .description)
        model = try? container.decodeIfPresent(String.self, forKey: .model)
        provider = try? container.decodeIfPresent(String.self, forKey: .provider)
        skillCount = try? container.decodeIfPresent(Int.self, forKey: .skillCount)
        let meta = try? container.decodeIfPresent(UIMeta.self, forKey: .uiMeta)
        bot = meta?.bot
        pause = meta?.usual?.pause
        uiMetaRevisions = (try? container.decodeIfPresent([String: JSONValue].self, forKey: .uiMetaRevisions))?
            .compactMapValues(\.intValue)
        hasAvatar = try? container.decodeIfPresent(Bool.self, forKey: .hasAvatar)
        canonicalSession = try? container.decodeIfPresent(SessionSummary.self, forKey: .canonicalSession)
        previousNames = (try? container.decodeIfPresent([String].self, forKey: .previousNames)) ?? []
    }

    private struct UIMeta: Decodable {
        let bot: BotMeta?
        let usual: UsualMeta?

        init(from decoder: any Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            bot = try? container.decodeIfPresent(BotMeta.self, forKey: .bot)
            usual = try? container.decodeIfPresent(UsualMeta.self, forKey: .usual)
        }

        private enum CodingKeys: String, CodingKey {
            case bot = "hermes-bots"
            case usual = "usual-bot"
        }
    }

    /// `ui_meta['usual-bot']`, which only Usual Bot writes.
    private struct UsualMeta: Decodable {
        let pause: BotPauseCopy?

        init(from decoder: any Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            pause = try? container.decodeIfPresent(BotPauseCopy.self, forKey: .pause)
        }

        private enum CodingKeys: String, CodingKey { case pause }
    }

    private enum CodingKeys: String, CodingKey {
        case name, displayName, description, model, provider, skillCount, uiMeta, uiMetaRevisions, hasAvatar
        case canonicalSession, previousNames
    }
}

struct ProfileList: Decodable, Sendable {
    let profiles: [ProfileRow]
}

extension Contact {
    /// A Bot for a profile, hidden or not (`ProfileRow.isHidden`).
    init(profile: ProfileRow) {
        let name = [profile.bot?.title, profile.displayName].lazy
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .first { !$0.isEmpty }
        let chat = profile.canonicalSession
        let preview = [chat?.preview.map(Self.plainPreview), profile.description].lazy
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .first { !$0.isEmpty }
        self.init(
            id: profile.name,
            name: name ?? Self.friendlyName(forProfile: profile.name),
            tint: profile.bot?.color,
            preview: preview,
            lastActive: chat?.lastActive.flatMap { $0 > 0 ? Date(timeIntervalSince1970: $0) : nil },
            isPinned: profile.bot?.pinned ?? false,
            chatID: chat.map { $0.resolvedId ?? $0.id },
            details: AgentDetails(
                profile: profile.name, description: profile.description?.nonBlank, model: profile.model?.nonBlank,
                provider: profile.provider?.nonBlank, skillCount: profile.skillCount),
            picture: profile.hasAvatar == true
                ? Picture(
                    revision: profile.uiMetaRevisions?["hermes-bots"] ?? 0, isPhoto: profile.bot?.imageKind == "photo")
                : nil,
            sectionID: profile.bot?.sectionId?.nonBlank,
            sectionName: profile.bot?.sectionName?.trimmingCharacters(in: .whitespacesAndNewlines).nonBlank)
    }

    /// Previews are the start of the last message, usually Markdown, cut at 80 characters by the
    /// gateway (so bold or code can be left unclosed). The list shows them as plain text.
    static func plainPreview(_ text: String) -> String {
        if let note = GatewayTurn.preview(of: text) { return note }
        // The Bot chose not to reply: no words, so the row falls back to the Bot's description.
        if Silence.isMarker(text) { return "" }
        // A widget line, whole or cut short by the gateway, isn't words to read.
        let words = text.replacing(/::preview\{[^}]*\}?/, with: "")
        if words != text, words.allSatisfy(\.isWhitespace) { return WidgetDirective.sentWords }
        let text = Self.flattenBlocks(words)
        // Hermes's `tts_<date>…` or Fish Audio's `fish-<hex>` (`SpokenAudio.isSpeechFile`).
        let speechPath = #"(MEDIA:)?[`"']?(/|~/)\S*(tts_\d|fish-[0-9a-f])"#
        if let speech = text.range(of: speechPath, options: .regularExpression) {
            // An agent naming the voice file it made; often cut short, so the name can't be checked.
            let label = text[..<speech.lowerBound].trimmingCharacters(in: .whitespaces)
            if label.isEmpty || label.hasSuffix(":") { return String(localized: "Voice memo") }
        }
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        let closed = Self.closingCutLink(text)
        var plain = (try? AttributedString(markdown: closed, options: options)).map { String($0.characters) } ?? closed
        for marker in ["**", "__", "~~", "`"] {
            plain = plain.replacingOccurrences(of: marker, with: "")
        }
        let trimmed = plain.trimmingCharacters(in: .whitespaces).drop { "#>".contains($0) }
        return trimmed.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    /// Tables, lists and code fences as the words in them, which inline Markdown leaves alone: a
    /// table's cells and rows run on with " · " between them, the row under its header goes (whole or
    /// cut short), and so do list markers and fence lines.
    private static func flattenBlocks(_ text: String) -> String {
        var lines: [String] = []
        var lastWasRow = false
        for raw in text.split(separator: "\n", omittingEmptySubsequences: false) {
            var line = raw.trimmingCharacters(in: .whitespaces)
            if line.hasPrefix("```") || line.hasPrefix("~~~") { continue }
            if line.hasPrefix("|") {
                let cells = line.split(separator: "|").map { $0.trimmingCharacters(in: .whitespaces) }
                    .filter { !$0.isEmpty }
                if cells.allSatisfy({ $0.allSatisfy { "-:".contains($0) } }) { continue }
                let row = cells.joined(separator: " · ")
                if lastWasRow, let previous = lines.popLast() {
                    lines.append(previous + " · " + row)
                } else {
                    lines.append(row)
                }
                lastWasRow = true
                continue
            }
            if !line.isEmpty { lastWasRow = false }
            if let marker = line.firstMatch(of: /^(?:[-*+]|\d{1,3}[.)])\s+/) {
                line = String(line[marker.range.upperBound...])
            }
            lines.append(line)
        }
        return lines.joined(separator: "\n")
    }

    /// A link the gateway's cut left open in its address, as just its words: Markdown can't read it,
    /// so the row would show the brackets and the address. A cut in its words is left alone: a lone
    /// `[` may be the message's own.
    private static func closingCutLink(_ text: String) -> String {
        let cut = text.hasSuffix("...") ? "..." : ""
        if let match = text.firstMatch(of: /\[([^\[\]\n]*)\]\([^()\s]*$/) {
            return text[..<match.range.lowerBound] + match.1 + cut
        }
        return text
    }

    /// The name an untitled profile shows, matching the official app: the primary profile, literally
    /// called `default`, is "Hermes"; others read as words, so `job-scout` becomes "Job Scout".
    public static func friendlyName(forProfile name: String) -> String {
        if name.lowercased() == "default" { return "Hermes" }
        let words = name.split(whereSeparator: { $0 == "-" || $0 == "_" })
        guard !words.isEmpty else { return name }
        return words.map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined(separator: " ")
    }
}
