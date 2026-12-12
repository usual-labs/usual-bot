import Foundation

/// A Bot's role in a few words, for the sidebar: "Keeps the books" from "Keeps the books: invoices,
/// receipts and the monthly close." Hermes has no short role field, only the description the
/// official app saves, so the role is the description when it's short already, or else its first
/// phrase when that's short. A description that's one long sentence gives none, and the row shows
/// the name alone rather than a phrase cut off mid-way.
public enum BotRole {
    /// The longest description shown whole.
    static let wholeLimit = 32
    /// The longest first phrase shown.
    static let phraseLimit = 24

    public static func short(_ description: String?) -> String? {
        guard let line = description?.split(whereSeparator: \.isNewline).first else { return nil }
        let text = trimmed(String(line))
        guard !text.isEmpty else { return nil }
        if text.count <= wholeLimit { return text }
        let phrase = trimmed(firstPhrase(of: text))
        guard phrase.count >= 3, phrase.count <= phraseLimit, phrase != text else { return nil }
        return phrase
    }

    /// Up to the first comma, semicolon, colon, full stop, dash between spaces or bracket.
    private static func firstPhrase(of text: String) -> String {
        var end = text.endIndex
        for mark in [",", ";", ":", ". ", " — ", " – ", " - ", " ("] {
            if let range = text.range(of: mark), range.lowerBound < end { end = range.lowerBound }
        }
        return String(text[..<end])
    }

    /// Without spaces at the ends or a closing full stop.
    private static func trimmed(_ text: String) -> String {
        var text = text.trimmingCharacters(in: .whitespaces)
        while text.hasSuffix(".") || text.hasSuffix("…") { text.removeLast() }
        return text.trimmingCharacters(in: .whitespaces)
    }
}

extension Contact {
    /// What the Bot is for, in a few words (`BotRole`); `nil` for rooms and Bots without a short one.
    /// Also `nil` while the preview is the description itself, as for a Bot with no chat yet
    /// (`Contact(profile:)`), so the row and VoiceOver don't say it twice.
    public var role: String? {
        guard kind == .agent, let description = details?.description else { return nil }
        let trimmed = description.trimmingCharacters(in: .whitespacesAndNewlines)
        if preview?.trimmingCharacters(in: .whitespacesAndNewlines) == trimmed { return nil }
        return BotRole.short(description)
    }
}
