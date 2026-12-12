import Foundation

/// A reply that asks you to do a step on the Bot's computer: sign in, a code, a CAPTCHA, a
/// payment.
///
/// Hermes has no event for this. Its Bot Screen guide says a Bot that reaches such a step "says
/// so in its reply and ends its turn", and nothing on the gateway waits. So this is read from the
/// chat: the newest turn has ended, used the screen (`computer_use` or a browser tool), and its
/// reply has a sentence about one of those steps that asks you for it. English only; a miss shows
/// no card, and a wrong card has Skip.
public struct ComputerAsk: Equatable, Sendable {
    /// Stable for one reply while the app runs, so a skipped card stays skipped. Made from the words
    /// alone: a reply's date and row change when the chat attaches again (a live reply is dated when
    /// it arrived, then by the gateway).
    public let id: String
    /// The reply's sentence that asks, in the Bot's words.
    public let why: String

    init?(_ state: ThreadState) {
        guard !state.isRunning else { return nil }
        let items = state.items
        // The newest reply, with nothing after it but its turn's progress.
        guard let reply = items.lastIndex(where: { !$0.isProgress }), case .assistant(let text) = items[reply].content
        else { return nil }
        var usedScreen = false
        var prompt = ""
        for item in items[..<reply].reversed() {
            if case .activity(let steps) = item.content {
                if steps.contains(where: { Self.usesScreen($0.name) }) { usedScreen = true }
                continue
            }
            if item.startsAskTurn {
                if case .user(let text) = item.content { prompt = text }
                break
            }
        }
        guard usedScreen, let why = Self.sentence(in: AgentAlert.plain(text)) else { return nil }
        id = "\(prompt)\n\(why)"
        self.why = why
    }

    static func usesScreen(_ tool: String) -> Bool {
        tool == "computer_use" || tool.hasPrefix("browser")
    }

    /// Words, whole, for a step a person has to do on the Bot's screen.
    private static let cues =
        #"\b(log ?in(to)?|sign[ -]?in|2fa|two[ -]factor|verification code|one-time code|captcha|payment|"#
        + #"checkout|take over|hand (it )?back)\b"#

    /// And that the sentence asks you for it, rather than reports it: a question, "please", "you
    /// need/to/can…", or a sentence that starts by telling you to.
    private static let asking =
        #"\?|\bplease\b|\b(can|could|would|will) you\b|\byou(['’]ll| will)? (need|have) to\b|\byou must\b"#
        + #"|\b(wants|needs|need|for) you( to)?\b|\byour turn\b|^(take over|sign in|log in|enter|complete|"#
        + #"solve|approve|confirm)\b"#

    /// Whether `sentence` asks you to do one of those steps.
    static func asks(_ sentence: String) -> Bool {
        sentence.range(of: cues, options: [.regularExpression, .caseInsensitive]) != nil
            && sentence.range(of: asking, options: [.regularExpression, .caseInsensitive]) != nil
    }

    /// The first sentence of `text` that asks for one of those steps, shortened to fit a card.
    static func sentence(in text: String) -> String? {
        var found: String?
        text.enumerateSubstrings(in: text.startIndex..., options: .bySentences) { sentence, _, _, stop in
            guard let sentence else { return }
            let trimmed = sentence.trimmingCharacters(in: .whitespacesAndNewlines)
            if Self.asks(trimmed) {
                found = trimmed
                stop = true
            }
        }
        guard let found, !found.isEmpty else { return nil }
        return found.count > 240 ? String(found.prefix(239)) + "…" : found
    }
}

extension TranscriptItem {
    fileprivate var isProgress: Bool {
        if case .progress = content { true } else { false }
    }

    /// Something that starts a turn: your message, or one the Bot was sent.
    fileprivate var startsAskTurn: Bool {
        switch content {
        case .user, .botMessage, .botAnswer, .routine, .background: true
        default: false
        }
    }
}
