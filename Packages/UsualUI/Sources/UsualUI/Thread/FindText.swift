import Foundation
import HermesKit

/// The texts a message draws on its own, each with the characters Find marks in it
/// (`FindHighlight`), for Find to count in (`ChatFind.Index`): counted and marked are then the
/// same thing, and a message is counted exactly when a mark lands in it. Read off the main thread
/// (`FindIndex`), so it parses for itself rather than through the views' remembered parses.
enum FindText {
    /// The settings that change what a message draws, which Find's index is read with: when one
    /// changes, it reads the chat again. What a row keeps for itself (a routine's Show All, a JSON
    /// block's tree) isn't here (`known-issues.md`).
    struct Drawing: Equatable, Sendable {
        /// Settings › General's "Show routine results" (`RoutineLine`), on unless turned off.
        var routinesShown = true

        @MainActor static func now(in settings: UserDefaults) -> Drawing {
            Drawing(routinesShown: settings.object(forKey: AppPreferences.showRoutineResultsKey) as? Bool ?? true)
        }
    }

    static func texts(of item: TranscriptItem, drawing: Drawing = Drawing()) -> [String] {
        switch item.content {
        case .user(let text):
            yours(text)
        case .assistant(let text), .member(_, let text), .background(_, let text):
            reply(MarkdownBlock.parse(text))
        case .routine(_, let output):
            // What `RoutineLine` shows: the start of a long one, or nothing while folded.
            drawing.routinesShown && !output.isEmpty ? reply(MarkdownBlock.parse(ReportPeek.peek(output))) : []
        default:
            []
        }
    }

    /// A reply's blocks as `MarkdownView` draws them: a paragraph, heading, list item or quote
    /// each (the Mac's text view of a run of them marks within each, `RichText.findable`), each
    /// table cell, code as shown, and a paragraph with maths in it by its words between the
    /// formulas (`MathText.words`). Pictures, files, diagrams, pages and formulas have no words
    /// Find marks.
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
            case .math(let source):
                source.display ? [] : MathText.words(paragraph: source.text)
            default:
                []
            }
        }
    }

    /// Your words as your bubble draws them (`UserBubbleContent.split`): as typed, without the
    /// attachment lines, a voice note's transcript (shown under the note) or what you quoted
    /// (a line of its own, not marked).
    static func yours(_ text: String) -> [String] {
        UserBubbleContent.split(text).parts.compactMap { part in
            if case .text(let words) = part { words } else { nil }
        }
    }
}

extension UserBubbleContent {
    /// What your bubble shows of what you sent: the attachments above it, a voice note's
    /// transcript under the note, and the rest as quotes and your words. Find reads your words
    /// the same way (`FindText.yours`).
    nonisolated static func split(_ text: String) -> (
        attachments: [AttachmentRef], transcript: String?, parts: [QuotedMessage.Part]
    ) {
        let (withQuote, attachments) = AttachmentRef.split(text)
        let spoken: (text: String, transcript: String?) =
            attachments.contains { VoiceNote.isVoiceNote($0.path) }
            ? VoiceNote.split(withQuote) : (text: withQuote, transcript: nil)
        return (attachments, spoken.transcript, QuotedMessage.parts(spoken.text))
    }
}
