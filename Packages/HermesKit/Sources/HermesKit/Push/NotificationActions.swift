import CryptoKit
import Foundation

/// What a notification can be answered with, without opening the app: Allow once or Deny on an
/// approval, a question's choices or a typed answer, and Reply on a message.
///
/// The notification extension (`NotificationService`) can't link this package, so it spells the
/// same identifiers and keys itself. Change both together.
public enum NotificationActions {
    // MARK: - Categories

    public static let approvalCategory = "usualbot.approval"
    /// An approval that doesn't offer "once": Deny only, and the app for the rest.
    public static let approvalDenyCategory = "usualbot.approval.deny"
    /// A question whose choices don't fit as buttons, or allow several: a typed answer only.
    public static let questionCategory = "usualbot.question"
    public static let messageCategory = "usualbot.message"
    /// A question's category with its own choices as buttons, named after them, so the same choices
    /// make the same category.
    public static func questionCategory(choices: [String]) -> String {
        guard !choices.isEmpty else { return questionCategory }
        let digest = SHA256.hash(data: Data(choices.joined(separator: "\u{1F}").utf8))
        return questionCategory + "." + digest.prefix(8).map { String(format: "%02x", $0) }.joined()
    }

    // MARK: - Actions

    public static let allow = "allow"
    public static let deny = "deny"
    public static let answer = "answer"
    public static let reply = "reply"
    static let choicePrefix = "choice."
    public static func choice(_ index: Int) -> String { choicePrefix + String(index) }

    // MARK: - What a notification carries (`userInfo`)

    /// The request's ID, as Hermes's `prompt_id`.
    public static let promptKey = "prompt"
    /// `approval` or `question`: what the notification can answer. Missing on a push from a plugin
    /// before 0.18.0, which gets no answer actions.
    public static let askKey = "ask"
    /// A question's choices, as its buttons show them.
    public static let choicesKey = "choices"
    /// Whether the approval offers "once"; Deny is always there.
    public static let allowsOnceKey = "allows_once"

    /// A question's choices show as buttons only when there are this many or fewer: more don't fit
    /// on a notification, and the typed answer is there for those.
    public static let maxChoices = 4
    /// A button's title, longer than this, is cut with "…".
    public static let maxChoiceLength = 40

    /// The choices a question can show as buttons; none when they don't fit or several may be
    /// picked. Whole, as the answer sends them: `title(_:)` cuts them for the button.
    public static func buttons(for choices: [String], allowsMultiple: Bool) -> [String] {
        guard !allowsMultiple, (1...maxChoices).contains(choices.count) else { return [] }
        return choices
    }

    /// A choice as its button shows it: one line, cut with "…" when long.
    public static func title(_ choice: String) -> String {
        let line = choice.split(whereSeparator: \.isNewline).joined(separator: " ")
        return line.count <= maxChoiceLength ? line : String(line.prefix(maxChoiceLength - 1)) + "…"
    }

    /// The question's choice at `index`, checked against the one the notification showed: a
    /// question that changed since doesn't take an answer meant for another.
    static func choice(at index: Int, of choices: [String], shown: String?) -> String? {
        guard choices.indices.contains(index), shown == nil || choices[index] == shown else { return nil }
        return choices[index]
    }

    /// What `ask` and the request in a notification say, for `userInfo`.
    public static func info(for ask: NotificationAsk) -> [String: Any] {
        switch ask {
        case .approval(let prompt, let allowsOnce):
            [promptKey: prompt, askKey: "approval", allowsOnceKey: allowsOnce]
        case .question(let prompt, let choices):
            [promptKey: prompt, askKey: "question", choicesKey: choices]
        }
    }

    /// The category a notification asking `ask` takes.
    public static func category(for ask: NotificationAsk) -> String {
        switch ask {
        case .approval(_, let allowsOnce): allowsOnce ? approvalCategory : approvalDenyCategory
        case .question(_, let choices): questionCategory(choices: choices)
        }
    }
}

/// A request a notification can answer.
public enum NotificationAsk: Equatable, Sendable {
    /// An approval, by its prompt ID, and whether it offers "once".
    case approval(prompt: String, allowsOnce: Bool)
    /// A question asking one thing, by its prompt ID, with the choices its buttons show (none when
    /// they don't fit).
    case question(prompt: String, choices: [String])

    public var prompt: String {
        switch self {
        case .approval(let prompt, _), .question(let prompt, _): prompt
        }
    }

    /// What a notification says about `approval`.
    init(_ approval: ApprovalPrompt) {
        self = .approval(prompt: approval.id, allowsOnce: approval.choices.contains(.once))
    }

    /// What a notification says about `prompt`, or `nil` when it asks more than one thing: those
    /// are answered in the app.
    init?(_ prompt: ClarifyPrompt) {
        guard prompt.questions.count == 1, let question = prompt.questions.first else { return nil }
        self = .question(
            prompt: prompt.id,
            choices: NotificationActions.buttons(for: question.choices, allowsMultiple: question.allowsMultiple))
    }
}

/// What you chose on a notification.
public enum NotificationResponse: Equatable, Sendable {
    /// Allow once or Deny, on the approval `prompt`.
    case approve(prompt: String, ApprovalPrompt.Choice)
    /// The choice at `index` of the question `prompt`, as its button said.
    case pick(prompt: String, index: Int, shown: String?)
    /// A typed answer to the question `prompt`.
    case answer(prompt: String, String)
    /// A typed message into the chat.
    case reply(String)

    /// The response for `action` on a notification carrying `info`, or `nil` for a tap that only
    /// opens the app, or an action the notification doesn't carry what it needs for.
    public init?(action: String, text: String?, info: [AnyHashable: Any]) {
        let prompt = info[NotificationActions.promptKey] as? String
        let ask = info[NotificationActions.askKey] as? String
        switch action {
        case NotificationActions.allow:
            guard let prompt, ask == "approval" else { return nil }
            self = .approve(prompt: prompt, .once)
        case NotificationActions.deny:
            guard let prompt, ask == "approval" else { return nil }
            self = .approve(prompt: prompt, .deny)
        case NotificationActions.answer:
            guard let prompt, ask == "question", let text = text?.nonBlank else { return nil }
            self = .answer(prompt: prompt, text)
        case NotificationActions.reply:
            guard let text = text?.nonBlank else { return nil }
            self = .reply(text)
        default:
            guard action.hasPrefix(NotificationActions.choicePrefix), let prompt, ask == "question",
                let index = Int(action.dropFirst(NotificationActions.choicePrefix.count))
            else { return nil }
            let shown = (info[NotificationActions.choicesKey] as? [String]).flatMap {
                $0.indices.contains(index) ? $0[index] : nil
            }
            self = .pick(prompt: prompt, index: index, shown: shown)
        }
    }
}

/// How answering from a notification went.
public enum NotificationOutcome: Equatable, Sendable {
    /// The gateway has the answer or the message.
    case done
    /// Nothing waits on that request any more: answered on another device, timed out or withdrawn.
    case settled
    /// It didn't go, for the reason given; what to do next is part of it.
    case failed(String)
}
