import Foundation

/// A reply that asks you to do a step on the Bot's computer: sign in, a code, a CAPTCHA, a
/// payment.
///
/// Hermes has no event for this. Its Bot Screen guide says a Bot that reaches such a step "says
/// so in its reply and ends its turn", and nothing on the gateway waits. So this is read from the
/// chat: the newest turn has ended, used the screen (`computer_use` or a browser tool), and its
/// reply has a sentence about one of those steps. English only; a miss shows no card, and a wrong
/// card has Skip.
public struct ComputerAsk: Equatable, Sendable {
    /// Stable for one reply while the app runs, so a skipped card stays skipped.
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
        for item in items[..<reply].reversed() {
            if case .activity(let steps) = item.content {
                if steps.contains(where: { Self.usesScreen($0.name) }) { usedScreen = true }
                continue
            }
            if item.startsAskTurn { break }
        }
        guard usedScreen, let why = Self.sentence(in: AgentAlert.plain(text)) else { return nil }
        id = "\(items[reply].date?.timeIntervalSince1970 ?? 0) \(why)"
        self.why = why
    }

    static func usesScreen(_ tool: String) -> Bool {
        tool == "computer_use" || tool.hasPrefix("browser")
    }

    /// Words a Bot uses when a person has to act on its screen.
    private static let cues = [
        "log in", "login", "log into", "sign in", "sign-in", "signin", "2fa", "two-factor", "two factor",
        "verification code", "one-time code", "captcha", "payment", "take over", "hand back", "hand it back",
    ]

    /// The first sentence of `text` with one of the cues, shortened to fit a card.
    static func sentence(in text: String) -> String? {
        var found: String?
        text.enumerateSubstrings(in: text.startIndex..., options: .bySentences) { sentence, _, _, stop in
            guard let sentence else { return }
            let lowered = sentence.lowercased()
            if Self.cues.contains(where: { lowered.contains($0) }) {
                found = sentence.trimmingCharacters(in: .whitespacesAndNewlines)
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
