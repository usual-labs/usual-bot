import AppIntents
import Foundation
import HermesKit

/// Sends a message to a Bot or room, after saying what it will send. Runs without opening the app.
struct MessageBotIntent: AppIntent {
    static let title: LocalizedStringResource = "Message a Bot"
    static let description = IntentDescription(
        "Sends a message to a Bot or room. If a reply is running, it's queued."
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
        try ShortcutHost.check(chat.place)
        try await requestConfirmation(
            actionName: .send, dialog: "Send “\(preview)” to \(chat.name)\(chat.place.suffix)?")
        let delivery = try await ShortcutHost.run { model async throws(ShortcutProblem) in
            try await model.sendFromShortcut(text, to: chat.contactID, on: chat.place.gatewayID)
        }
        switch delivery {
        case .sent: return .result(dialog: "Sent to \(chat.name).")
        case .queued: return .result(dialog: "\(chat.name) is replying. Your message is next in the queue.")
        case .joinedReply: return .result(dialog: "\(chat.name) was replying, so your message went into that reply.")
        case .behindUnsent:
            return .result(
                dialog:
                    "Queued behind a message that didn't send. Open the chat to send both.")
        }
    }
}

/// Sends a question to a Bot and hands its answer back to Shortcuts as text.
struct AskBotIntent: AppIntent {
    static let title: LocalizedStringResource = "Ask a Bot"
    static let description = IntentDescription(
        "Asks a Bot and returns its answer. A slow answer stays in the chat."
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
        try ShortcutHost.check(bot.place)
        try ShortcutHost.checkUnlocked()
        try await requestConfirmation(actionName: .send, dialog: "Ask \(bot.name)\(bot.place.suffix) “\(preview)”?")
        // One budget for connecting, opening the chat and the answer.
        let answer = try await ShortcutHost.run { model async throws(ShortcutProblem) in
            try await model.askFromShortcut(text, of: bot.contactID, on: bot.place.gatewayID, within: Self.answerLimit)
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
        try ShortcutHost.check(chat.place)
        host.model.requestedContactID = chat.contactID
        host.showApp()
        return .result()
    }
}

/// Opens a Bot's chat and starts talking to it, as the chat's call button does.
struct StartVoiceChatIntent: AppIntent {
    static let title: LocalizedStringResource = "Start a Voice Chat"
    static let description = IntentDescription(
        "Starts a voice chat with a Bot, once any reply has finished."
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
        try ShortcutHost.check(bot.place)
        guard let contact = model.shortcutChats.first(where: { $0.id == bot.contactID }), contact.kind == .agent
        else {
            throw ShortcutFailure(ShortcutProblem.noSuchChat.errorDescription ?? "")
        }
        model.thread(for: contact).callRequestedAt = .now
        model.requestedContactID = contact.id
        host.showApp()
        return .result()
    }
}

/// Runs one of a Bot's routines now, as Run Now does, after saying which.
struct RunRoutineIntent: AppIntent {
    static let title: LocalizedStringResource = "Run a Routine Now"
    static let description = IntentDescription(
        "Runs a Bot's routine now. The result goes where the routine sends it.")
    static let supportedModes: IntentModes = .background

    @Parameter(title: "Routine")
    var routine: RoutineEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Run \(\.$routine) now")
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try ShortcutHost.check(routine.place)
        try await requestConfirmation(
            actionName: .run, dialog: "Run “\(routine.name)” for \(routine.botName)\(routine.place.suffix) now?")
        let name = try await ShortcutHost.run { model async throws(ShortcutProblem) in
            try await model.runRoutineFromShortcut(routine.routineID, of: routine.botID, on: routine.place.gatewayID)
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

/// Notes in Settings › Diagnostics that this moment felt slow, with what's on screen. Runs without
/// bringing anything forward, so Back Tap or the Action button marks the screen you're on.
struct MarkSlowMomentIntent: AppIntent {
    static let title: LocalizedStringResource = "Mark a Slow Moment"
    static let description = IntentDescription(
        "Notes in Usual Bot's diagnostics that this moment felt slow. Needs Record diagnostics on."
    )
    static let supportedModes: IntentModes = .background

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let host = try ShortcutHost.current()
        guard host.model.markSlowMoment() else {
            return .result(dialog: "Turn on Record diagnostics in Usual Bot's Settings first.")
        }
        return .result(dialog: "Slow moment marked.")
    }
}
