import Foundation

/// A voice note you send: a recording that goes as a file, named so the app can show it again as
/// one, with what the Bot's speech-to-text heard written in the message. Hermes's Webapp doesn't
/// transcribe an audio file itself (an `@file:` to one reaches the model as "binary file, use your
/// tools"), so the words go in the text for the Bot to read, as Hermes does for voice messages on
/// Telegram and the other platforms.
public enum VoiceNote {
    /// The gateway keeps an upload's name, adding `-2` and so on when the chat has one already.
    public static let fileName = "Voice note.m4a"

    /// Whether a path names a voice note sent from this app.
    public static func isVoiceNote(_ path: String) -> Bool {
        let name = (path as NSString).lastPathComponent
        return name.hasPrefix("Voice note") && (name as NSString).pathExtension.lowercased() == "m4a"
    }

    /// Starts the line that carries the transcript. Not translated: it's what the Bot reads, and
    /// what the app looks for in the history.
    static let transcriptPrefix = "Voice note transcript: "

    /// `text` with the transcript as its last line, when there is one.
    public static func message(_ text: String, transcript: String?) -> String {
        let words = (transcript ?? "").split(whereSeparator: \.isNewline).joined(separator: " ")
            .trimmingCharacters(in: .whitespaces)
        guard !words.isEmpty else { return text }
        let line = transcriptPrefix + "\u{201C}" + words + "\u{201D}"
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty ? line : text + "\n\n" + line
    }

    /// Takes the transcript line off the end of a message's text (its attachments already split
    /// off): what you wrote, and what your voice note said.
    public static func split(_ text: String) -> (text: String, transcript: String?) {
        var lines = text.components(separatedBy: "\n")
        guard let last = lines.last, last.hasPrefix(transcriptPrefix) else { return (text, nil) }
        lines.removeLast()
        var words = String(last.dropFirst(transcriptPrefix.count)).trimmingCharacters(in: .whitespaces)
        if words.hasPrefix("\u{201C}"), words.hasSuffix("\u{201D}"), words.count >= 2 {
            words = String(words.dropFirst().dropLast())
        }
        let rest = lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
        return (rest, words.isEmpty ? nil : words)
    }
}
