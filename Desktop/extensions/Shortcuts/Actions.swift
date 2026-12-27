import AppIntents
import ExtensionFoundation
import Foundation

/// Usual Bot Desktop's actions in Shortcuts and Siri, the Mac app's own (App/Shortcuts). Electron has
/// no App Intents, so they're in an extension: it asks you, and the app does it (`Asks`).
@main struct ShortcutsExtension: AppIntentsExtension {}

extension AppIntent {
    /// Says what's about to happen, and stops when you say no.
    fileprivate func confirm(_ action: ConfirmationActionName, _ words: String) async throws {
        if #available(macOS 15.0, *) {
            try await requestConfirmation(actionName: action, dialog: "\(words)")
        } else {
            try await requestConfirmation(result: .result(dialog: "\(words)"), confirmationActionName: action)
        }
    }
}

/// Enough of a message to recognise it in a confirmation.
private func preview(_ text: String) -> String {
    let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
    return text.count > 140 ? String(text.prefix(140)) + "…" : text
}

/// Sends a message to a Bot or room, after saying what it will send. Runs without showing the app.
struct MessageBot: AppIntent {
    static let title: LocalizedStringResource = "Message a Bot"
    static let description = IntentDescription("Sends a message to a Bot or room. If a reply is running, it’s queued.")

    @Parameter(title: "To")
    var chat: ChatEntity

    @Parameter(title: "Message", inputOptions: String.IntentInputOptions(multiline: true))
    var text: String

    static var parameterSummary: some ParameterSummary {
        Summary("Send \(\.$text) to \(\.$chat)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await confirm(.send, String(localized: "Send “\(preview(text))” to \(chat.name)\(chat.place.suffix)?"))
        let answer = try await Asks.ask(.message, gateway: chat.place.gateway, chat: chat.chat, text: text)
        return .result(dialog: "\(answer.words ?? "")")
    }
}

/// Sends a question to a Bot and hands its answer back to Shortcuts as text.
struct AskBot: AppIntent {
    static let title: LocalizedStringResource = "Ask a Bot"
    static let description = IntentDescription("Asks a Bot and returns its answer. A slow answer stays in the chat.")

    @Parameter(title: "Bot")
    var bot: BotEntity

    @Parameter(title: "Question", inputOptions: String.IntentInputOptions(multiline: true))
    var text: String

    static var parameterSummary: some ParameterSummary {
        Summary("Ask \(\.$bot) \(\.$text)")
    }

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        try await confirm(.send, String(localized: "Ask \(bot.name)\(bot.place.suffix) “\(preview(text))”?"))
        let answer = try await Asks.ask(.ask, gateway: bot.place.gateway, chat: bot.chat, text: text).words ?? ""
        return .result(value: answer, dialog: "\(answer)")
    }
}

/// Opens a chat or room in the app.
struct OpenChat: AppIntent {
    static let title: LocalizedStringResource = "Open a Chat"
    static let description = IntentDescription("Opens a Bot’s chat or a room in Usual Bot Desktop.")

    @Parameter(title: "Chat")
    var chat: ChatEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Open \(\.$chat)")
    }

    func perform() async throws -> some IntentResult {
        _ = try await Asks.ask(.open, gateway: chat.place.gateway, chat: chat.chat, bringForward: true)
        return .result()
    }
}

/// Opens a Bot's chat and starts talking to it, as the chat's call button does.
struct StartVoiceChat: AppIntent {
    static let title: LocalizedStringResource = "Start a Voice Chat"
    static let description = IntentDescription("Starts a voice chat with a Bot, once any reply has finished.")

    @Parameter(title: "Bot")
    var bot: BotEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Start a voice chat with \(\.$bot)")
    }

    func perform() async throws -> some IntentResult {
        _ = try await Asks.ask(.call, gateway: bot.place.gateway, chat: bot.chat, bringForward: true)
        return .result()
    }
}

/// Runs one of a Bot's routines now, as Run Now does, after saying which.
struct RunRoutine: AppIntent {
    static let title: LocalizedStringResource = "Run a Routine Now"
    static let description = IntentDescription(
        "Runs a Bot’s routine now. The result goes where the routine sends it.")

    @Parameter(title: "Routine")
    var routine: RoutineEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Run \(\.$routine) now")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await confirm(
            .run, String(localized: "Run “\(routine.name)” for \(routine.botName)\(routine.place.suffix) now?"))
        let answer = try await Asks.ask(
            .runRoutine, gateway: routine.place.gateway, chat: routine.bot, routine: routine.routine)
        return .result(dialog: "\(answer.words ?? "")")
    }
}

/// What Siri, Spotlight and Shortcuts offer without any setup.
struct Phrases: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: MessageBot(),
            phrases: [
                "Message \(\.$chat) in \(.applicationName)",
                "Send a message with \(.applicationName)",
                "Message a Bot in \(.applicationName)",
            ],
            shortTitle: "Message a Bot", systemImageName: "paperplane")
        AppShortcut(
            intent: AskBot(),
            phrases: ["Ask \(\.$bot) in \(.applicationName)", "Ask a Bot in \(.applicationName)"],
            shortTitle: "Ask a Bot", systemImageName: "questionmark.bubble")
        AppShortcut(
            intent: OpenChat(),
            phrases: ["Open \(\.$chat) in \(.applicationName)", "Open a chat in \(.applicationName)"],
            shortTitle: "Open a Chat", systemImageName: "bubble.left.and.bubble.right")
        AppShortcut(
            intent: StartVoiceChat(),
            phrases: ["Talk to \(\.$bot) in \(.applicationName)", "Start a voice chat in \(.applicationName)"],
            shortTitle: "Voice Chat", systemImageName: "waveform")
        AppShortcut(
            intent: RunRoutine(),
            // No phrase names a routine: learning their names would read every Bot's routines each time.
            phrases: ["Run a routine in \(.applicationName)"],
            shortTitle: "Run a Routine", systemImageName: "clock.arrow.circlepath")
    }
}
