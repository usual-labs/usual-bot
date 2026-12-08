import Foundation

/// The notes on marked-up pictures, as text sent with them: the Bot sees the numbered pins, and
/// reads what each one means here.
public enum PictureNotes {
    /// `text`, then a line for each marked-up picture: "Notes on screen.png: 1: this button is cut
    /// off; 2: the logo is blurry". A pin left without a note keeps its number and isn't listed.
    public static func message(_ text: String, with attachments: [Attachment]) -> String {
        let lines = attachments.compactMap(line(for:))
        guard !lines.isEmpty else { return text }
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return (words.isEmpty ? lines : [text] + lines).joined(separator: "\n\n")
    }

    static func line(for attachment: Attachment) -> String? {
        let notes = attachment.notes.enumerated().compactMap { index, note -> String? in
            // One line a picture: a note typed over several lines joins up.
            let note = note.split(whereSeparator: \.isNewline).joined(separator: " ")
                .trimmingCharacters(in: .whitespaces)
            return note.isEmpty ? nil : "\(index + 1): \(note)"
        }
        guard !notes.isEmpty else { return nil }
        return "Notes on \(attachment.name): " + notes.joined(separator: "; ")
    }
}
