import HermesKit

/// The texts a message draws on its own, each with the characters Find marks in it
/// (`FindHighlight`), for Find to count in (`ChatFind.Index`): counted and marked are then the
/// same thing, and a message is counted exactly when a mark lands in it.
@MainActor enum FindText {
    static func texts(of item: TranscriptItem) -> [String] {
        switch item.content {
        case .user(let text): yours(text)
        case .assistant(let text), .member(_, let text): reply(MarkdownBlock.blocks(of: text))
        default: []
        }
    }

    /// A reply's blocks as `MarkdownView` draws them, from the same remembered parse: a
    /// paragraph, heading, list item or quote each (the Mac's text view of a run of them marks
    /// within each, `RichText.findable`), each table cell, and code as shown. Pictures, files,
    /// diagrams, pages and formulas have no words Find marks.
    static func reply(_ blocks: [MarkdownBlock]) -> [String] {
        blocks.flatMap { block -> [String] in
            switch block {
            case .paragraph(let text), .heading(_, let text), .listItem(_, _, let text), .quote(let text):
                [String(text.characters)]
            case .table(let table):
                (table.header + table.rows.joined()).map { String($0.characters) }
            case .code(let language, let code):
                // A diagram shows its drawing, not its words.
                language?.lowercased() == "mermaid" ? [] : [code]
            default:
                []
            }
        }
    }

    /// Your words as your bubble draws them (`UserBubbleContent`): as typed, without the
    /// attachment lines, a voice note's transcript (shown under the note) or what you quoted
    /// (a line of its own, not marked).
    static func yours(_ text: String) -> [String] {
        let (withQuote, attachments) = AttachmentRef.split(text)
        let spoken =
            attachments.contains { VoiceNote.isVoiceNote($0.path) } ? VoiceNote.split(withQuote).text : withQuote
        return QuotedMessage.parts(spoken).compactMap { part in
            if case .text(let words) = part { words } else { nil }
        }
    }
}
