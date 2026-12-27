import AppIntents
import ExtensionFoundation

/// Usual Bot Desktop's action in Shortcuts, and in Siri through a shortcut that uses it. Electron
/// has no App Intents, so they're in an extension: it hands the message to the app, which sends it.
@main struct ShortcutsExtension: AppIntentsExtension {}

struct MessageBot: AppIntent {
    static let title: LocalizedStringResource = "Message a Bot"
    static let description = IntentDescription("Sends a message to one of your Bots in Usual Bot Desktop.")

    @Parameter(title: "Message", inputOptions: String.IntentInputOptions(multiline: true))
    var message: String

    @Parameter(title: "Bot", description: "The Bot’s name. Left empty, Usual Bot Desktop asks who it’s for.")
    var bot: String?

    static var parameterSummary: some ParameterSummary {
        Summary("Send \(\.$message) to \(\.$bot)")
    }

    func perform() async throws -> some IntentResult {
        let folder = try SharedFolder.newItem()
        let name = bot?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        try SharedFolder.finish(folder, from: "shortcut", text: message, bot: name.isEmpty ? nil : name)
        // Without a name the app has to ask, in its window.
        await SharedFolder.tellApp(bringForward: name.isEmpty)
        return .result()
    }
}
