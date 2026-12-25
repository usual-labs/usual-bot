import Foundation

/// Something an agent did that you aren't looking at.
public struct AgentAlert: Equatable, Sendable {
    public enum Kind: Equatable, Sendable {
        /// A reply, or a message the agent sent by itself.
        case message
        /// An agent is waiting on you: an approval, a question, a secret or a stopped room reply.
        case needsYou
        case taskFinished
        /// A goal ended by itself: done, out of turns, or unable to go on.
        case goalEnded
        /// A routine's result landed in the Inbox. `subtitle` names the routine.
        case routineResult
    }

    /// Stable for a request, so its notification can be taken back.
    public let id: String
    public let kind: Kind
    /// Who in a room spoke, or the task that finished.
    public let subtitle: String?
    /// What was said or asked, in plain words. May be private: previews can be turned off.
    public let preview: String
    /// The request a "needs you" alert can be answered about from the notification, if any.
    public var ask: NotificationAsk? = nil
    /// Counts as needing you for a chat's notification level (`ChatAlerts`), though it shows as
    /// its own kind: a run that failed, or a card that waits on you.
    public var urgent = false

    /// Whether "Only When It Needs Me" lets it through.
    public var needsYou: Bool { kind == .needsYou || urgent }
    /// A reply that asks you to the Bot's computer (`ComputerAsk`). The gateway pushes it as an
    /// ordinary message, which a chat set to notify only when it needs you holds back.
    public var isComputerAsk = false
    /// The Inbox result it tells of (`InboxResult.id`), so opening it opens the Inbox.
    public var inboxResult: String? = nil
    /// The Bot that spoke, when this alert is a room message. `nil` in a Bot's own chat, where
    /// the contact is the Bot.
    public var sender: Contact.ID? = nil

    /// Markdown's words on one line: no heading, list, quote, table or code fence marks, bold and
    /// code as plain words, links by their text, and no widget lines ("Sent a widget" when that's
    /// all there is). A reply notification uses `banner` instead. Not for a command to approve,
    /// where a `*` is part of the command.
    ///
    /// `Integrations/usual-bot/plain.py` does the same to what the gateway pushes.
    public static func plain(_ markdown: String) -> String {
        let inline = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        var inCode = false
        var lines: [String] = []
        var widget = false
        for line in markdown.split(whereSeparator: \.isNewline) {
            var line = line.trimmingCharacters(in: .whitespaces)
            if line.hasPrefix("```") || line.hasPrefix("~~~") {
                inCode.toggle()
            } else if inCode {
                lines.append(line)
            } else if WidgetDirective.parse(line) != nil {
                // A page that runs only in the chat; the rest of the message says what it is.
                widget = true
            } else if line.contains(where: { !"-*_=|: ".contains($0) }) {
                // Any other line is a rule, a table's divider or the line under a heading.
                line = line.replacing(/^(>\s*)*(#{1,6}\s+|[-*+]\s+)?/, with: "")
                if line.hasPrefix("|") {
                    let cells = line.split(separator: "|").map { $0.trimmingCharacters(in: .whitespaces) }
                    line = cells.joined(separator: " · ")
                }
                let words = try? AttributedString(markdown: line, options: inline)
                lines.append(words.map { String($0.characters) } ?? line)
            }
        }
        let plain = lines.joined(separator: " ").split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return plain.isEmpty && widget ? WidgetDirective.sentWords : plain
    }
}

extension ChatThread {
    func announce(_ reply: TranscriptItem) {
        guard case .assistant(let text) = reply.content else { return }
        // The turn's end already updated `sidebar`: a reply asking you to the Bot's computer needs you.
        let asks = sidebar.computerAsk != nil
        alert?(
            AgentAlert(
                id: UUID().uuidString, kind: asks ? .needsYou : .message, subtitle: nil,
                preview: asks ? AgentAlert.plain(text) : AgentAlert.banner(text), isComputerAsk: asks))
    }

    /// Alerts about the newest reply in `history`, which came in while the app wasn't connected.
    func announceReply(in history: [HistoryMessage]) {
        guard let text = history.last(where: { $0.role == "assistant" && $0.text?.nonBlank != nil })?.text else {
            return
        }
        alert?(AgentAlert(id: UUID().uuidString, kind: .message, subtitle: nil, preview: AgentAlert.banner(text)))
    }

    /// Alerts about what's newly waiting on you, and takes back what no longer is.
    func announceRequests() {
        let waiting = waitingRequests
        for request in waiting where !announcedRequests.contains(request.id) && !isVisible {
            alert?(
                AgentAlert(id: request.id, kind: .needsYou, subtitle: nil, preview: request.text, ask: ask(request.id)))
        }
        let ids = Set(waiting.map(\.id))
        for id in announcedRequests.subtracting(ids) { alertWithdrawn?(id) }
        announcedRequests = ids
    }

    /// What a notification about the request `id` can answer: approvals and one-thing questions.
    private func ask(_ id: String) -> NotificationAsk? {
        if let approval = approvals.first(where: { $0.id == id }) { return NotificationAsk(approval) }
        return questions.first(where: { $0.id == id }).flatMap(NotificationAsk.init)
    }

    private var waitingRequests: [(id: String, text: String)] {
        let commands = approvals.map {
            (id: $0.id, text: $0.waitingAsk(advanced: AppView.isAdvanced))
        }
        let asked = questions.map {
            let question = $0.questions.first.map { AgentAlert.plain($0.text) }
            return (id: $0.id, text: question ?? String(localized: "Has a question"))
        }
        let secrets = secrets.map { prompt in
            switch prompt.kind {
            case .secret(let name, _, _): (id: prompt.id, text: String(localized: "Asks for \(name)"))
            case .sudo: (id: prompt.id, text: String(localized: "Asks for the sudo password"))
            }
        }
        let vault = vaultPrompts.map { (id: $0.id, text: String(localized: "Needs you for a sign-in")) }
        let apps = connection.map { [(id: $0.request.id, text: $0.request.alertText)] } ?? []
        return commands + asked + secrets + vault + apps
    }
}
