import AppIntents
import Foundation
import HermesKit

/// Sends a message to a Bot or room, after saying what it will send. Runs without opening the app.
struct MessageBotIntent: AppIntent {
    static let title: LocalizedStringResource = "Message a Bot"
    static let description = IntentDescription(
        "Sends a message to a Bot or room in Usual Bot, as if you'd typed it. While a reply is running, it waits its turn."
    )
    static let supportedModes: IntentModes = .background

    @Parameter(title: "To")
    var chat: ChatEntity

    @Parameter(title: "Message", inputOptions: String.IntentInputOptions(keyboardType: .default, multiline: true))
    var text: String

    static var parameterSummary: some ParameterSummary {
        Summary("Send \(\.$text) to \(\.$chat)")
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let preview = ShortcutText.preview(text)
        try await requestConfirmation(actionName: .send, dialog: "Send “\(preview)” to \(chat.name)?")
        let delivery = try await ShortcutHost.run { model async throws(ShortcutProblem) in
            try await model.sendFromShortcut(text, to: chat.id)
        }
        switch delivery {
        case .sent: return .result(dialog: "Sent to \(chat.name).")
        case .queued: return .result(dialog: "\(chat.name) is replying. Your message is next in the queue.")
        case .joinedReply: return .result(dialog: "\(chat.name) was replying, so your message went into that reply.")
        }
    }
}

/// Sends a question to a Bot and hands its answer back to Shortcuts as text.
struct AskBotIntent: AppIntent {
    static let title: LocalizedStringResource = "Ask a Bot"
    static let description = IntentDescription(
        "Sends a question to a Bot in Usual Bot and returns its answer as text. If the answer takes too long, it's in the chat."
    )
    static let supportedModes: IntentModes = .background

    @Parameter(title: "Bot")
    var bot: BotEntity

    @Parameter(title: "Question", inputOptions: String.IntentInputOptions(keyboardType: .default, multiline: true))
    var text: String

    static var parameterSummary: some ParameterSummary {
        Summary("Ask \(\.$bot) \(\.$text)")
    }

    /// iOS gives an app running a Shortcut in the background less time than the Mac does; a reply
    /// still running then is in the chat.
    #if os(iOS)
        private static let answerLimit: Duration = .seconds(25)
    #else
        private static let answerLimit: Duration = .seconds(90)
    #endif

    @MainActor
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let preview = ShortcutText.preview(text)
        try await requestConfirmation(actionName: .send, dialog: "Ask \(bot.name) “\(preview)”?")
        let answer = try await ShortcutHost.run { model async throws(ShortcutProblem) in
            try await model.askFromShortcut(text, of: bot.id, within: Self.answerLimit)
        }
        return .result(value: answer, dialog: "\(answer)")
    }
}

/// Opens a chat or room in the app.
struct OpenChatIntent: AppIntent {
    static let title: LocalizedStringResource = "Open a Chat"
    static let description = IntentDescription("Opens a Bot's chat or a room in Usual Bot.")
    static let supportedModes: IntentModes = .foreground(.immediate)

    @Parameter(title: "Chat")
    var chat: ChatEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Open \(\.$chat)")
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        let host = try ShortcutHost.current()
        host.model.requestedContactID = chat.id
        host.showApp()
        return .result()
    }
}

/// Opens a Bot's chat and starts talking to it, as the chat's call button does.
struct StartVoiceChatIntent: AppIntent {
    static let title: LocalizedStringResource = "Start a Voice Chat"
    static let description = IntentDescription(
        "Opens a Bot's chat in Usual Bot and starts a voice chat with it. If the Bot is replying, the voice chat starts when it's done."
    )
    static let supportedModes: IntentModes = .foreground(.immediate)

    @Parameter(title: "Bot")
    var bot: BotEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Start a voice chat with \(\.$bot)")
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        let host = try ShortcutHost.current()
        let model = host.model
        // Launched for this, the app may not have read its saved sign-in yet.
        await model.loadForShortcut()
        guard let contact = model.shortcutChats.first(where: { $0.id == bot.id }), contact.kind == .agent else {
            throw ShortcutFailure(ShortcutProblem.noSuchChat.errorDescription ?? "")
        }
        model.thread(for: contact).wantsCall = true
        model.requestedContactID = contact.id
        host.showApp()
        return .result()
    }
}

/// Runs one of a Bot's routines now, as Run Now does, after saying which.
struct RunRoutineIntent: AppIntent {
    static let title: LocalizedStringResource = "Run a Routine Now"
    static let description = IntentDescription(
        "Runs one of a Bot's routines now in Usual Bot. Its result goes wherever the routine sends it.")
    static let supportedModes: IntentModes = .background

    @Parameter(title: "Routine")
    var routine: RoutineEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Run \(\.$routine) now")
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await requestConfirmation(actionName: .run, dialog: "Run “\(routine.name)” for \(routine.botName) now?")
        let name = try await ShortcutHost.run { model async throws(ShortcutProblem) in
            try await model.runRoutineFromShortcut(routine.routineID, of: routine.botID)
        }
        return .result(dialog: "Started “\(name)”. Its result goes where the routine sends it.")
    }
}

enum ShortcutText {
    /// Enough of a message to recognise it in a confirmation.
    static func preview(_ text: String) -> String {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return text.count > 140 ? String(text.prefix(140)) + "…" : text
    }
}
