import Foundation

/// Asks for the Ask Hermes sheet: a message to the main Bot, which does the setup in its chat.
public struct AskHermesRequest: Identifiable, Equatable, Sendable {
    public let id = UUID()
    /// The message to start from, already ending with `AskHermes.care(secretTool:)`. `nil` opens
    /// on the list of prepared messages.
    public let message: String?
    /// What to run on the gateway's computer instead, for when the main Bot can't.
    public let command: String?

    public init(message: String? = nil, command: String? = nil) {
        self.message = message
        self.command = command
    }
}

/// Setup the app has no screen for, written as a message to the main Bot.
public enum AskHermesTopic: String, CaseIterable, Identifiable, Sendable {
    case email, skill, voice, backup, messaging, trouble

    public var id: Self { self }

    public var title: String {
        switch self {
        case .email: String(localized: "Connect email or a calendar")
        case .skill: String(localized: "Add a skill")
        case .voice: String(localized: "Set up voice replies")
        case .backup: String(localized: "Back up Hermes")
        case .messaging: String(localized: "Connect Discord, Slack or Signal")
        case .trouble: String(localized: "Something isn't working")
        }
    }

    public var symbol: String {
        switch self {
        case .email: "envelope"
        case .skill: "puzzlepiece.extension"
        case .voice: "waveform"
        case .backup: "externaldrive"
        case .messaging: "bubble.left.and.bubble.right"
        case .trouble: "stethoscope"
        }
    }

    /// What to ask for, before `AskHermes.care(secretTool:)`.
    public var request: String {
        switch self {
        case .email:
            String(localized: "Connect my email and calendar so you can read and manage them for me.")
        case .skill:
            String(localized: "Help me add a skill. Ask what I want it for and suggest a few.")
        case .voice:
            String(localized: "Set up voice replies, so you can answer me out loud.")
        case .backup:
            String(
                localized:
                    "Back up Hermes: settings, Bots, skills and chats. Tell me where the backup goes and how to restore it."
            )
        case .messaging:
            String(
                localized: "Connect Discord, Slack or Signal so I can message my Bots there. Ask me which one first.")
        case .trouble:
            String(
                localized: "Something isn't working in Hermes. Find out what's wrong and tell me how you'd fix it.")
        }
    }

    /// The `hermes` command that does it on the gateway's computer (`website/docs/reference/cli-commands.md`).
    public var command: String {
        switch self {
        case .email: "hermes connectors list"
        case .skill: "hermes skills browse"
        case .voice: "hermes setup tts"
        case .backup: "hermes backup"
        case .messaging: "hermes gateway setup"
        case .trouble: "hermes doctor"
        }
    }
}

/// The main Bot (the `default` profile), as Ask Hermes finds it.
public enum MainBotState: Equatable, Sendable {
    case ready(Contact)
    /// Messages still reach a paused Bot (decisions.md › Pausing Bots); the sheet says so.
    case paused(Contact)
    /// Out of the sidebar, so its chat can't open: Show puts it back.
    case hidden(Contact)
    case missing
}

public enum AskHermes {
    /// Every message ends with this: the plan first, nothing changed unasked, keys never in the
    /// chat. With the plugin, `request_secret` asks for a key in a private card (decisions.md ›
    /// The gateway plugin).
    public static func care(secretTool: Bool) -> String {
        secretTool
            ? String(
                localized:
                    "Explain your plan first, and ask before you change anything. If you need a key or password, ask me with the request_secret tool, never in the chat."
            )
            : String(
                localized:
                    "Explain your plan first, and ask before you change anything. Don't ask me to paste a key or password in the chat: tell me where to put it instead."
            )
    }

    /// `request` with `care(secretTool:)` after it.
    public static func message(_ request: String, secretTool: Bool) -> String {
        let request = request.trimmingCharacters(in: .whitespacesAndNewlines)
        return request.isEmpty ? care(secretTool: secretTool) : request + "\n\n" + care(secretTool: secretTool)
    }
}

extension AppModel {
    /// Opens Ask Hermes. `request` says what to set up, in the user's words ("Connect Telegram so
    /// I can message my Bots there."); the app adds the line about plans, approval and keys, and
    /// the user can change all of it before it goes. With no `request`, the sheet offers the
    /// prepared ones. `command` is what to run instead where the main Bot can't change Hermes.
    public func askHermes(_ request: String? = nil, command: String? = nil) {
        askHermesRequest = AskHermesRequest(
            message: request.map { AskHermes.message($0, secretTool: hasSecretTool) }, command: command)
    }

    /// Opens Ask Hermes on `message` as it is, with no line added.
    public func askHermes(prepared message: String) {
        askHermesRequest = AskHermesRequest(message: message)
    }

    /// Puts `message` in the main Bot's message box, after anything typed there, and opens its
    /// chat, for you to read and send: nothing goes, and nothing runs. `false` when the main Bot
    /// isn't in the sidebar (missing or hidden), for Ask Hermes's sheet to handle instead. A paused
    /// main Bot still gets it: messages reach it (decisions.md › Pausing Bots).
    @discardableResult
    public func draftForMainBot(_ message: String) -> Bool {
        guard let bot = contacts.first(where: \.isMainBot) else { return false }
        appendToDraft(message, in: bot.id)
        requestedContactID = bot.id
        return true
    }

    /// The prepared message for `topic`, as the sheet fills it in.
    public func askHermesMessage(_ topic: AskHermesTopic) -> String {
        AskHermes.message(topic.request, secretTool: hasSecretTool)
    }

    /// Whether Bots can ask for keys in a private card: the plugin's `request_secret`, which an
    /// older plugin, or none, doesn't have. Taken as there while the app hasn't heard.
    public var hasSecretTool: Bool {
        switch push.phase {
        case .notInstalled: false
        case .ready: !push.needsUpdate
        case .loading, .failed: true
        }
    }

    public var mainBotState: MainBotState {
        if let bot = contacts.first(where: \.isMainBot) {
            return bot.pausedSince == nil ? .ready(bot) : .paused(bot)
        }
        if let bot = hiddenBots.first(where: \.isMainBot) { return .hidden(bot) }
        return .missing
    }

    /// Where the main Bot's commands run, once its chat has said (`session.info`).
    public var mainBotTerminal: TerminalBackend? {
        // Made if need be, so a view reading this sees the chat's answer come in.
        contacts.first(where: \.isMainBot).flatMap { thread(for: $0).terminalBackend }
    }

    /// Opens the main Bot's chat, so it says where its commands run.
    public func prepareAskHermes() {
        guard let bot = contacts.first(where: \.isMainBot) else { return }
        let thread = thread(for: bot)
        if !thread.isOpening, !thread.isAttached { openThread(for: bot) }
    }

    /// Sends `text` to the main Bot, as its message box would, and opens its chat.
    public func sendAskHermes(_ text: String) async throws(ShortcutProblem) {
        guard let bot = contacts.first(where: \.isMainBot) else { throw .noSuchChat }
        try await sendFromShortcut(text, to: bot.id)
        requestedContactID = bot.id
    }
}
